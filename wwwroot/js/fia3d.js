// 3D Fia med knuff board using Three.js (global THREE from CDN).
(function () {
    const U = 1;                      // grid unit in world space
    const STARTIDX = [0, 13, 26, 39];  // ring start index per color
    const COLORS = [0xe9523f, 0x3f7de9, 0xf2c33d, 0x46c06a];

    // 52-cell shared ring, grid (col,row) on a 15x15 board.
    const RING = [
        [1,6],[2,6],[3,6],[4,6],[5,6],[6,5],[6,4],[6,3],[6,2],[6,1],[6,0],
        [7,0],[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[9,6],[10,6],[11,6],[12,6],
        [13,6],[14,6],[14,7],[14,8],[13,8],[12,8],[11,8],[10,8],[9,8],[8,9],
        [8,10],[8,11],[8,12],[8,13],[8,14],[7,14],[6,14],[6,13],[6,12],[6,11],
        [6,10],[6,9],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8],[0,7],[0,6]
    ];
    // 6-cell private home stretch per color toward centre (7,7).
    const HOME = [
        [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],   // red
        [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],   // blue
        [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]],// yellow
        [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]] // green
    ];
    const YARD = [
        [[2,10],[4,10],[2,12],[4,12]],   // red  (bottom-left)
        [[2,2],[4,2],[2,4],[4,4]],       // blue (top-left)
        [[10,2],[12,2],[10,4],[12,4]],   // yellow (top-right)
        [[10,10],[12,10],[10,12],[12,12]]// green (bottom-right)
    ];

    function gx(c) { return (c - 7) * U; }
    function gy(r) { return (r - 7) * U; }

    function cellWorld(color, steps, pieceId) {
        if (steps <= -1) { const s = YARD[color][pieceId]; return [gx(s[0]), gy(s[1])]; }
        if (steps <= 50) { const c = RING[(STARTIDX[color] + steps) % 52]; return [gx(c[0]), gy(c[1])]; }
        if (steps <= 56) { const c = HOME[color][steps - 51]; return [gx(c[0]), gy(c[1])]; }
        // finished – fan the four pieces around the centre goal
        const a = pieceId * Math.PI / 2;
        return [Math.cos(a) * 0.5, Math.sin(a) * 0.5];
    }

    let scene, cam, renderer, raf, dotNet;
    let dice, diceSpin = 0, diceTarget = null;
    const pieces = {};   // key `${color}-${id}` -> { mesh, tx, tz, hop }
    let audio;

    function tile(x, z, color, h = 0.08) {
        const g = new THREE.BoxGeometry(0.92, h, 0.92);
        const m = new THREE.MeshStandardMaterial({ color, roughness: .7 });
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set(x, 0.16, z);
        scene.add(mesh);
        return mesh;
    }

    function buildBoard() {
        const base = new THREE.Mesh(
            new THREE.BoxGeometry(15.4, 0.3, 15.4),
            new THREE.MeshStandardMaterial({ color: 0x2a1f4d, roughness: .9 }));
        base.position.y = 0;
        base.receiveShadow = true;
        scene.add(base);

        for (const [c, r] of RING) tile(gx(c), gy(r), 0xece3ff);
        for (let col = 0; col < 4; col++) {
            const s = RING[STARTIDX[col]];
            tile(gx(s[0]), gy(s[1]), COLORS[col]);
            for (const [c, r] of HOME[col]) tile(gx(c), gy(r), COLORS[col]);
            // yard pad
            const y = YARD[col];
            const cx = (y[0][0] + y[3][0]) / 2, cy = (y[0][1] + y[3][1]) / 2;
            const pad = new THREE.Mesh(
                new THREE.BoxGeometry(4, 0.12, 4),
                new THREE.MeshStandardMaterial({ color: COLORS[col], roughness: .8, transparent: true, opacity: .35 }));
            pad.position.set(gx(cx), 0.14, gy(cy));
            scene.add(pad);
        }
        // centre goal
        const goal = new THREE.Mesh(
            new THREE.CylinderGeometry(1.3, 1.3, 0.2, 6),
            new THREE.MeshStandardMaterial({ color: 0xffcf3f, metalness: .3, roughness: .4 }));
        goal.position.set(0, 0.18, 0);
        scene.add(goal);
    }

    function makeDice() {
        const faces = [];
        for (let n = 1; n <= 6; n++) {
            const cv = document.createElement('canvas');
            cv.width = cv.height = 128;
            const x = cv.getContext('2d');
            x.fillStyle = '#fdfbff'; x.fillRect(0, 0, 128, 128);
            x.fillStyle = '#1b1530';
            const pts = {
                1: [[64,64]],
                2: [[36,36],[92,92]],
                3: [[36,36],[64,64],[92,92]],
                4: [[36,36],[92,36],[36,92],[92,92]],
                5: [[36,36],[92,36],[64,64],[36,92],[92,92]],
                6: [[36,32],[92,32],[36,64],[92,64],[36,96],[92,96]]
            }[n];
            for (const [px, py] of pts) { x.beginPath(); x.arc(px, py, 13, 0, 7); x.fill(); }
            faces.push(new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(cv), roughness: .5 }));
        }
        // BoxGeometry face order: +x,-x,+y,-y,+z,-z
        const order = [faces[0], faces[5], faces[1], faces[4], faces[2], faces[3]];
        dice = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), order);
        dice.position.set(6.5, 2, 6.5);
        scene.add(dice);
    }

    // face-up rotations so a given value points to the camera/up
    const DICE_ROT = {
        1: [0, 0, 0], 2: [-Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2],
        4: [0, 0, -Math.PI / 2], 5: [Math.PI / 2, 0, 0], 6: [Math.PI, 0, 0]
    };

    function ensureAudio() {
        if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
        return audio;
    }
    function blip(freq, dur, type = 'sine', vol = .2) {
        try {
            const a = ensureAudio();
            const o = a.createOscillator(), g = a.createGain();
            o.type = type; o.frequency.value = freq;
            g.gain.value = vol;
            o.connect(g); g.connect(a.destination);
            o.start();
            g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
            o.stop(a.currentTime + dur);
        } catch (e) { }
    }
    const sound = {
        dice: () => { for (let i = 0; i < 6; i++) setTimeout(() => blip(120 + Math.random() * 180, .07, 'square', .15), i * 70); },
        move: () => blip(520, .12, 'triangle'),
        knuff: () => { blip(90, .3, 'sawtooth', .3); },
        win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, .25, 'triangle', .25), i * 180))
    };

    function pawn(color) {
        const grp = new THREE.Group();
        const body = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.32, 0.7, 16),
            new THREE.MeshStandardMaterial({ color, roughness: .4, metalness: .15 }));
        body.position.y = 0.35;
        const head = new THREE.Mesh(
            new THREE.SphereGeometry(0.22, 16, 16),
            new THREE.MeshStandardMaterial({ color, roughness: .4, metalness: .15 }));
        head.position.y = 0.8;
        grp.add(body); grp.add(head);
        return grp;
    }

    const fia3d = {
        init(canvasId, ref) {
            dotNet = ref;
            const canvas = document.getElementById(canvasId);
            if (!canvas || !window.THREE) return;
            scene = new THREE.Scene();
            scene.background = new THREE.Color(0x140f25);
            scene.fog = new THREE.Fog(0x140f25, 28, 46);

            cam = new THREE.PerspectiveCamera(50, canvas.clientWidth / canvas.clientHeight, 0.1, 100);
            cam.position.set(0, 17, 15);
            cam.lookAt(0, 0, 0);

            renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
            renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

            scene.add(new THREE.AmbientLight(0xffffff, 0.55));
            const dir = new THREE.DirectionalLight(0xffffff, 1.0);
            dir.position.set(8, 18, 8);
            scene.add(dir);

            buildBoard();
            makeDice();
            this._resize(canvas);
            window.addEventListener('resize', () => this._resize(canvas));

            const loop = () => {
                raf = requestAnimationFrame(loop);
                for (const k in pieces) {
                    const p = pieces[k];
                    p.mesh.position.x += (p.tx - p.mesh.position.x) * 0.18;
                    p.mesh.position.z += (p.tz - p.mesh.position.z) * 0.18;
                    const d = Math.hypot(p.tx - p.mesh.position.x, p.tz - p.mesh.position.z);
                    p.mesh.position.y = 0.16 + Math.min(d, 1) * 0.6;
                }
                if (diceSpin > 0) {
                    diceSpin -= 0.016;
                    dice.rotation.x += 0.3; dice.rotation.y += 0.24;
                    dice.position.y = 2 + Math.abs(Math.sin(diceSpin * 6)) * 1.5;
                    if (diceSpin <= 0 && diceTarget) {
                        dice.rotation.set(...diceTarget); dice.position.y = 2; diceTarget = null;
                    }
                }
                renderer.render(scene, cam);
            };
            loop();
        },

        _resize(canvas) {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            renderer.setSize(w, h, false);
            cam.aspect = w / h; cam.updateProjectionMatrix();
        },

        render(dto) {
            if (!scene) return;
            const seen = {};
            for (const pl of dto.players) {
                for (const pc of pl.pieces) {
                    const key = pl.color + '-' + pc.id;
                    seen[key] = true;
                    let entry = pieces[key];
                    if (!entry) {
                        const mesh = pawn(COLORS[pl.color]);
                        scene.add(mesh);
                        entry = pieces[key] = { mesh, tx: 0, tz: 0 };
                    }
                    const [wx, wz] = cellWorld(pl.color, pc.steps, pc.id);
                    if (entry.tx !== wx || entry.tz !== wz) {
                        if (entry.init) sound.move();
                        entry.tx = wx; entry.tz = wz; entry.init = true;
                    }
                    const sel = pl.isCurrent && dto.phase === 'Playing';
                    entry.mesh.scale.setScalar(sel ? 1.18 : 1);
                }
            }
            if (dto.phase === 'Finished') sound.win();
        },

        rollDice(value) {
            if (!dice) return;
            diceSpin = 1.0;
            diceTarget = DICE_ROT[value] || [0, 0, 0];
            sound.dice();
        },

        dispose() {
            cancelAnimationFrame(raf);
            scene = null; renderer && renderer.dispose && renderer.dispose();
            for (const k in pieces) delete pieces[k];
        }
    };

    window.fia3d = fia3d;
    window.fiaUtil = {
        copy(text) { navigator.clipboard && navigator.clipboard.writeText(text); },
        scrollBottom(id) { const e = document.getElementById(id); if (e) e.scrollTop = e.scrollHeight; },
        lsGet(key) { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } },
        lsSet(key, val) { try { localStorage.setItem(key, val); } catch (e) { } },
        qr(id, text) {
            const el = document.getElementById(id);
            if (!el || !window.QRCode) return;
            if (el.dataset.qr === text) return;   // already rendered for this url
            el.innerHTML = '';
            el.dataset.qr = text;
            new QRCode(el, {
                text, width: 180, height: 180,
                colorDark: '#1b1530', colorLight: '#ffffff',
                correctLevel: QRCode.CorrectLevel.M
            });
        }
    };
})();
