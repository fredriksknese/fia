// WebRTC mesh: every player connects peer-to-peer to every other player.
// Signaling (SDP/ICE) is relayed through the Blazor circuit -> GameManager.
(function () {
    const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
    let ref, myId, localStream;
    const peers = {}; // peerId -> RTCPeerConnection

    async function ensureLocal() {
        if (localStream) return localStream;
        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        } catch (e) {
            try { localStream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
            catch (e2) { localStream = null; }
        }
        const lv = document.getElementById('local-video');
        if (lv && localStream) lv.srcObject = localStream;
        return localStream;
    }

    function send(targetId, msg) {
        ref && ref.invokeMethodAsync('SendSignal', targetId, JSON.stringify(msg));
    }

    function createPeer(peerId, initiator) {
        if (peers[peerId]) return peers[peerId];
        const pc = new RTCPeerConnection(ICE);
        peers[peerId] = pc;

        if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));

        pc.onicecandidate = e => {
            if (e.candidate) send(peerId, { kind: 'ice', candidate: e.candidate });
        };
        pc.ontrack = e => {
            const v = document.getElementById('video-' + peerId);
            if (v) v.srcObject = e.streams[0];
        };
        pc.onnegotiationneeded = async () => {
            if (!initiator) return;
            try {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                send(peerId, { kind: 'offer', sdp: pc.localDescription });
            } catch (e) { }
        };
        return pc;
    }

    window.fiaRtc = {
        async init(dotNet, id) {
            ref = dotNet; myId = id;
            await ensureLocal();
        },

        async syncPeers(peerIds, id) {
            myId = id;
            await ensureLocal();
            const set = new Set(peerIds);
            for (const pid of peerIds) {
                if (!peers[pid]) createPeer(pid, myId < pid); // deterministic initiator
            }
            for (const pid of Object.keys(peers)) {
                if (!set.has(pid)) { peers[pid].close(); delete peers[pid]; }
            }
        },

        async onSignal(fromId, payload) {
            const msg = typeof payload === 'string' ? JSON.parse(payload) : payload;
            const pc = peers[fromId] || createPeer(fromId, false);
            try {
                if (msg.kind === 'offer') {
                    await pc.setRemoteDescription(msg.sdp);
                    const ans = await pc.createAnswer();
                    await pc.setLocalDescription(ans);
                    send(fromId, { kind: 'answer', sdp: pc.localDescription });
                } else if (msg.kind === 'answer') {
                    await pc.setRemoteDescription(msg.sdp);
                } else if (msg.kind === 'ice') {
                    await pc.addIceCandidate(msg.candidate);
                }
            } catch (e) { }
        },

        toggleMic(on) {
            localStream && localStream.getAudioTracks().forEach(t => t.enabled = on);
        },
        toggleCam(on) {
            localStream && localStream.getVideoTracks().forEach(t => t.enabled = on);
        },

        dispose() {
            for (const k in peers) { try { peers[k].close(); } catch (e) { } delete peers[k]; }
            if (localStream) localStream.getTracks().forEach(t => t.stop());
            localStream = null; ref = null;
        }
    };
})();
