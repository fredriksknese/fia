// Shake-to-roll via the DeviceMotion API, with a mouse/button fallback.
(function () {
    let ref, handler, last = 0;

    function onMotion(e) {
        const a = e.accelerationIncludingGravity || e.acceleration;
        if (!a) return;
        const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
        const now = Date.now();
        if (mag > 24 && now - last > 1200) {
            last = now;
            ref && ref.invokeMethodAsync('OnShake');
        }
    }

    window.fiaShake = {
        init(dotNet) {
            ref = dotNet;
            // iOS needs an explicit permission gesture; on other platforms
            // we can subscribe right away.
            if (typeof DeviceMotionEvent === 'undefined') return;
            if (typeof DeviceMotionEvent.requestPermission !== 'function') {
                handler = onMotion;
                window.addEventListener('devicemotion', handler);
            }
        },
        async requestPermission() {
            try {
                if (typeof DeviceMotionEvent !== 'undefined' &&
                    typeof DeviceMotionEvent.requestPermission === 'function') {
                    const res = await DeviceMotionEvent.requestPermission();
                    if (res !== 'granted') return;
                }
                if (!handler) {
                    handler = onMotion;
                    window.addEventListener('devicemotion', handler);
                }
            } catch (e) { }
        },
        dispose() {
            if (handler) window.removeEventListener('devicemotion', handler);
            handler = null; ref = null;
        }
    };
})();
