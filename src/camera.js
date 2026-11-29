import { createLookAtMat4 } from '../lib/utils.js';

/**
 * Câmera orbital: gira em torno de `target` (arrastar o mouse) e se aproxima/afasta
 * dele com a roda do mouse. As luzes ficam fixas no mundo, então a iluminação
 * não muda quando a câmera se move.
 */
export class OrbitCamera {
    constructor(canvas, options = {}) {
        const {
            target = [0, 1.5, 0],
            distance = 7,
            azimuth = 0.6,
            elevation = 0.42,
            minDistance = 3,
            maxDistance = 20,
            minElevation = 0.05,
            maxElevation = 1.5,
        } = options;

        this.target = target;
        this.distance = distance;
        this.azimuth = azimuth;
        this.elevation = elevation;
        this.minDistance = minDistance;
        this.maxDistance = maxDistance;
        this.minElevation = minElevation;
        this.maxElevation = maxElevation;

        this.dragging = false;
        this.lastX = 0;
        this.lastY = 0;

        canvas.addEventListener('pointerdown', (event) => {
            this.dragging = true;
            this.lastX = event.clientX;
            this.lastY = event.clientY;
            canvas.setPointerCapture(event.pointerId);
            canvas.style.cursor = 'grabbing';
        });

        canvas.addEventListener('pointermove', (event) => {
            if (!this.dragging) {
                return;
            }
            const dx = event.clientX - this.lastX;
            const dy = event.clientY - this.lastY;
            this.lastX = event.clientX;
            this.lastY = event.clientY;

            this.azimuth -= dx * 0.006;
            this.elevation = Math.min(this.maxElevation,
                Math.max(this.minElevation, this.elevation + dy * 0.006));
        });

        const stopDragging = (event) => {
            this.dragging = false;
            canvas.style.cursor = 'grab';
            if (canvas.hasPointerCapture(event.pointerId)) {
                canvas.releasePointerCapture(event.pointerId);
            }
        };
        canvas.addEventListener('pointerup', stopDragging);
        canvas.addEventListener('pointercancel', stopDragging);

        canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            const factor = Math.exp(event.deltaY * 0.001);
            this.distance = Math.min(this.maxDistance, Math.max(this.minDistance, this.distance * factor));
        }, { passive: false });
    }

    get eye() {
        const cosEl = Math.cos(this.elevation);
        return [
            this.target[0] + this.distance * cosEl * Math.sin(this.azimuth),
            this.target[1] + this.distance * Math.sin(this.elevation),
            this.target[2] + this.distance * cosEl * Math.cos(this.azimuth),
        ];
    }

    getViewMatrix() {
        return createLookAtMat4(this.eye, this.target, [0, 1, 0], true);
    }
}