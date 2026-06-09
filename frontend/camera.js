/* =====================================================
   Camera Sensing Module
   =====================
   Webcam-based object detection using color tracking.
   
   How it works:
   1. Access webcam via getUserMedia API
   2. Capture frames to an offscreen canvas
   3. Scan pixels for target color (configurable)
   4. Calculate centroid of detected color region
   5. Map detected position to simulation coordinates
   6. Send position to backend to control simulation objects
   
   Supported detection modes:
   - Color tracking: track objects of a specific color (default: red)
   - Motion detection: detect areas with significant frame-to-frame change
   ===================================================== */

class CameraSensor {
    constructor(options = {}) {
        // Configuration
        this.videoWidth = options.width || 320;
        this.videoHeight = options.height || 240;
        this.targetColor = options.targetColor || { h: 0, s: 70, l: 50 }; // Red in HSL
        this.colorTolerance = options.colorTolerance || 25;
        this.minBlobSize = options.minBlobSize || 80; // min pixels to count as detection
        this.simWidth = options.simWidth || 800;
        this.simHeight = options.simHeight || 600;

        // State
        this.video = null;
        this.captureCanvas = null;
        this.captureCtx = null;
        this.previewCanvas = null;
        this.previewCtx = null;
        this.isRunning = false;
        this.detectionLoop = null;
        this.lastFrame = null;

        // Detection results
        this.detectedPosition = null;   // {x, y} in sim coordinates
        this.rawPosition = null;        // {x, y} in camera coordinates
        this.detectionConfidence = 0;   // 0-100%
        this.blobSize = 0;
        this.motionLevel = 0;

        // Callbacks
        this.onDetection = options.onDetection || null;
        this.onMotion = options.onMotion || null;

        // Detection mode
        this.mode = 'color'; // 'color' or 'motion'
    }

    /**
     * Initialize webcam and canvases
     */
    async init(previewCanvasId) {
        // Create video element
        this.video = document.createElement('video');
        this.video.setAttribute('playsinline', '');
        this.video.setAttribute('autoplay', '');
        this.video.width = this.videoWidth;
        this.video.height = this.videoHeight;

        // Offscreen canvas for pixel analysis
        this.captureCanvas = document.createElement('canvas');
        this.captureCanvas.width = this.videoWidth;
        this.captureCanvas.height = this.videoHeight;
        this.captureCtx = this.captureCanvas.getContext('2d', { willReadFrequently: true });

        // Preview canvas (visible to user)
        if (previewCanvasId) {
            this.previewCanvas = document.getElementById(previewCanvasId);
            if (this.previewCanvas) {
                this.previewCanvas.width = this.videoWidth;
                this.previewCanvas.height = this.videoHeight;
                this.previewCtx = this.previewCanvas.getContext('2d');
            }
        }

        // Request webcam access
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: this.videoWidth },
                    height: { ideal: this.videoHeight },
                    facingMode: 'environment' // prefer rear camera on mobile
                }
            });
            this.video.srcObject = stream;
            await this.video.play();
            return true;
        } catch (err) {
            console.error('Camera access denied:', err);
            return false;
        }
    }

    /**
     * Start detection loop
     */
    start(fps = 15) {
        if (this.isRunning) return;
        this.isRunning = true;
        this.detectionLoop = setInterval(() => this.processFrame(), 1000 / fps);
    }

    /**
     * Stop detection loop
     */
    stop() {
        this.isRunning = false;
        if (this.detectionLoop) {
            clearInterval(this.detectionLoop);
            this.detectionLoop = null;
        }
    }

    /**
     * Release camera
     */
    destroy() {
        this.stop();
        if (this.video && this.video.srcObject) {
            this.video.srcObject.getTracks().forEach(t => t.stop());
        }
    }

    /**
     * Process a single camera frame
     */
    processFrame() {
        if (!this.video || this.video.readyState < 2) return;

        // Capture frame
        this.captureCtx.drawImage(this.video, 0, 0, this.videoWidth, this.videoHeight);
        const imageData = this.captureCtx.getImageData(0, 0, this.videoWidth, this.videoHeight);
        const pixels = imageData.data;

        if (this.mode === 'color') {
            this.detectColor(pixels, imageData);
        } else {
            this.detectMotion(pixels, imageData);
        }

        // Draw preview with annotations
        if (this.previewCtx) {
            this.drawPreview(imageData);
        }
    }

    /**
     * Color-based object detection
     * 
     * Algorithm:
     *   1. Convert each pixel from RGB to HSL
     *   2. Compare H, S, L to target color within tolerance
     *   3. Matching pixels → part of the detected blob
     *   4. Calculate centroid (average x, y of all matching pixels)
     *   5. Map centroid to simulation coordinates
     */
    detectColor(pixels, imageData) {
        let sumX = 0, sumY = 0, matchCount = 0;
        const w = this.videoWidth;
        const h = this.videoHeight;
        const maskData = new Uint8ClampedArray(pixels.length);

        for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];

            // Convert RGB to HSL
            const hsl = this.rgbToHsl(r, g, b);

            // Check if pixel matches target color
            const hDiff = Math.min(
                Math.abs(hsl.h - this.targetColor.h),
                360 - Math.abs(hsl.h - this.targetColor.h)
            );

            if (hDiff < this.colorTolerance &&
                hsl.s > this.targetColor.s - 30 &&
                hsl.l > 20 && hsl.l < 80) {
                
                const pixIdx = i / 4;
                const px = pixIdx % w;
                const py = Math.floor(pixIdx / w);

                sumX += px;
                sumY += py;
                matchCount++;

                // Mark detected pixels (for preview overlay)
                maskData[i] = 0;
                maskData[i + 1] = 255;
                maskData[i + 2] = 0;
                maskData[i + 3] = 120;
            }
        }

        this.blobSize = matchCount;

        if (matchCount >= this.minBlobSize) {
            // Centroid calculation
            const camX = sumX / matchCount;
            const camY = sumY / matchCount;

            this.rawPosition = { x: camX, y: camY };

            // Map to simulation coordinates (mirror X for natural movement)
            this.detectedPosition = {
                x: (1 - camX / w) * this.simWidth,
                y: (camY / h) * this.simHeight
            };

            this.detectionConfidence = Math.min(100,
                Math.round((matchCount / this.minBlobSize) * 10));

            // Fire callback
            if (this.onDetection) {
                this.onDetection(this.detectedPosition, this.detectionConfidence);
            }
        } else {
            this.detectedPosition = null;
            this.detectionConfidence = 0;
        }

        // Store mask for preview
        this._lastMask = maskData;
    }

    /**
     * Motion detection
     * 
     * Algorithm:
     *   1. Compare current frame with previous frame
     *   2. For each pixel, calculate absolute difference in RGB
     *   3. If difference > threshold → motion pixel
     *   4. Calculate centroid of motion region
     *   5. Calculate overall motion level (0-100%)
     */
    detectMotion(pixels, imageData) {
        if (!this.lastFrame) {
            this.lastFrame = new Uint8ClampedArray(pixels);
            return;
        }

        let sumX = 0, sumY = 0, motionCount = 0;
        const w = this.videoWidth;
        const threshold = 40;

        for (let i = 0; i < pixels.length; i += 4) {
            const diff = Math.abs(pixels[i] - this.lastFrame[i]) +
                        Math.abs(pixels[i + 1] - this.lastFrame[i + 1]) +
                        Math.abs(pixels[i + 2] - this.lastFrame[i + 2]);

            if (diff > threshold) {
                const pixIdx = i / 4;
                sumX += pixIdx % w;
                sumY += Math.floor(pixIdx / w);
                motionCount++;
            }
        }

        this.motionLevel = Math.min(100,
            Math.round((motionCount / (pixels.length / 4)) * 500));

        if (motionCount > this.minBlobSize) {
            const camX = sumX / motionCount;
            const camY = sumY / motionCount;

            this.detectedPosition = {
                x: (1 - camX / w) * this.simWidth,
                y: (camY / this.videoHeight) * this.simHeight
            };

            if (this.onMotion) {
                this.onMotion(this.detectedPosition, this.motionLevel);
            }
        }

        this.lastFrame = new Uint8ClampedArray(pixels);
    }

    /**
     * Draw preview with detection overlay
     */
    drawPreview(imageData) {
        if (!this.previewCtx) return;

        // Draw camera frame (mirrored for natural feel)
        this.previewCtx.save();
        this.previewCtx.translate(this.videoWidth, 0);
        this.previewCtx.scale(-1, 1);
        this.previewCtx.drawImage(this.video, 0, 0, this.videoWidth, this.videoHeight);
        this.previewCtx.restore();

        // Draw detection overlay
        if (this._lastMask && this.mode === 'color') {
            const overlayData = new ImageData(
                this._lastMask, this.videoWidth, this.videoHeight
            );
            // Use a temp canvas to mirror the overlay
            const tmp = document.createElement('canvas');
            tmp.width = this.videoWidth;
            tmp.height = this.videoHeight;
            const tmpCtx = tmp.getContext('2d');
            tmpCtx.putImageData(overlayData, 0, 0);

            this.previewCtx.save();
            this.previewCtx.translate(this.videoWidth, 0);
            this.previewCtx.scale(-1, 1);
            this.previewCtx.drawImage(tmp, 0, 0);
            this.previewCtx.restore();
        }

        // Draw crosshair on detected position
        if (this.rawPosition) {
            const dx = this.videoWidth - this.rawPosition.x; // mirrored
            const dy = this.rawPosition.y;

            this.previewCtx.strokeStyle = '#00ff88';
            this.previewCtx.lineWidth = 2;
            this.previewCtx.beginPath();
            this.previewCtx.moveTo(dx - 15, dy);
            this.previewCtx.lineTo(dx + 15, dy);
            this.previewCtx.moveTo(dx, dy - 15);
            this.previewCtx.lineTo(dx, dy + 15);
            this.previewCtx.stroke();

            // Circle around blob
            const blobRadius = Math.sqrt(this.blobSize / Math.PI);
            this.previewCtx.beginPath();
            this.previewCtx.arc(dx, dy, Math.min(blobRadius, 60), 0, Math.PI * 2);
            this.previewCtx.stroke();

            // Label
            this.previewCtx.fillStyle = '#00ff88';
            this.previewCtx.font = '11px "JetBrains Mono"';
            this.previewCtx.fillText(
                `(${Math.round(this.detectedPosition.x)}, ${Math.round(this.detectedPosition.y)}) ${this.detectionConfidence}%`,
                dx + 12, dy - 12
            );
        }

        // Status bar
        this.previewCtx.fillStyle = 'rgba(0,0,0,0.6)';
        this.previewCtx.fillRect(0, this.videoHeight - 22, this.videoWidth, 22);
        this.previewCtx.fillStyle = this.detectedPosition ? '#00ff88' : '#ff6b6b';
        this.previewCtx.font = '10px "JetBrains Mono"';
        this.previewCtx.fillText(
            `${this.mode.toUpperCase()} | ` +
            `Blob: ${this.blobSize}px | ` +
            `Conf: ${this.detectionConfidence}% | ` +
            (this.detectedPosition ? 'TRACKING' : 'SEARCHING'),
            6, this.videoHeight - 7
        );
    }

    /**
     * Set the target color to track (in HSL)
     */
    setTargetColor(h, s, l) {
        this.targetColor = { h, s, l };
    }

    /**
     * RGB to HSL conversion
     */
    rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h, s, l = (max + min) / 2;

        if (max === min) {
            h = s = 0;
        } else {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            switch (max) {
                case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
                case g: h = ((b - r) / d + 2) / 6; break;
                case b: h = ((r - g) / d + 4) / 6; break;
            }
        }

        return {
            h: Math.round(h * 360),
            s: Math.round(s * 100),
            l: Math.round(l * 100)
        };
    }

    /**
     * Get sensor data as a structured report (like a real sensor would output)
     */
    getSensorData() {
        return {
            sensor: 'Camera (Webcam)',
            mode: this.mode,
            status: this.isRunning ? 'ACTIVE' : 'INACTIVE',
            resolution: `${this.videoWidth}×${this.videoHeight}`,
            target_color_hsl: this.targetColor,
            detection: {
                detected: this.detectedPosition !== null,
                position: this.detectedPosition,
                confidence: this.detectionConfidence,
                blob_size_px: this.blobSize,
                motion_level: this.motionLevel,
            }
        };
    }
}

// Export for use in app.js
window.CameraSensor = CameraSensor;
