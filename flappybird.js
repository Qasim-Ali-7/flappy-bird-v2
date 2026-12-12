// Board setup
let board;
const boardWidth = 360;
const boardHeight = 640;
let context;

// Bird
const birdWidth = 34;
const birdHeight = 24;
const birdX = boardWidth / 8;
const birdY = boardHeight / 2;
const jumpVelocity = -350;      // Tuned jump speed (px/sec)
const gravityPerSec = 1400;     // Tuned fall gravity (px/sec^2)

let birdImg;
const bird = {
    x: birdX,
    y: birdY,
    width: birdWidth,
    height: birdHeight
};

// Pipes
let pipeArray = [];
const pipeWidth = 64;
const pipeHeight = 512;
const pipeSpeedPerSec = -150;   // Tuned pipe speed (px/sec)
const pipeSpawnIntervalMs = 1500;
let pipeSpawnTimerMs = 0;

let topPipeImg;
let bottomPipeImg;

// Top HUD clickable buttons (in canvas coordinates)
const soundBtn = { x: boardWidth - 154, y: 12, width: 72, height: 28 };
const pauseBtn = { x: boardWidth - 76,  y: 12, width: 64, height: 28 };

// Game state & polish
let velocityY = 0;
let gameOver = false;
let isPaused = false;
let resumeCountdownMs = 0;
const resumeCountdownDurationMs = 1800; // 3-2-1 countdown (600ms per step)
let gameOverTimestamp = 0;
const restartCooldownMs = 600;  // Tuned restart delay

let score = 0;
let displayedScore = 0;
let scorePopScale = 1;
let shakeTimerMs = 0;
let highScore = Number(localStorage.getItem("flappyHighScore")) || 0;
let isMuted = localStorage.getItem("flappyMuted") === "true";
let lastFrameTime = 0;
let audioCtx = null;

window.onload = function () {
    board = document.getElementById("board");
    board.width = boardWidth;
    board.height = boardHeight;
    context = board.getContext("2d");

    birdImg = new Image();
    birdImg.src = "./flappybird.png";

    topPipeImg = new Image();
    topPipeImg.src = "./toppipe.png";

    bottomPipeImg = new Image();
    bottomPipeImg.src = "./bottompipe.png";

    document.addEventListener("keydown", handleInput);
    board.addEventListener("touchstart", handlePointerInput, { passive: false });
    board.addEventListener("mousedown", handlePointerInput);

    requestAnimationFrame(update);
};

// Lightweight Web Audio synth (no external audio files needed)
function playTone(freq, endFreq, durationSec, type = "sine", gainPeak = 0.08) {
    if (isMuted) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    if (!audioCtx) {
        audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 20), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.01);
}

function playJumpSound() {
    playTone(320, 560, 0.09, "triangle", 0.08);
}

function playScoreSound() {
    playTone(660, 880, 0.11, "sine", 0.08);
}

function playHitSound() {
    playTone(170, 55, 0.18, "sawtooth", 0.11);
}

function toggleMute() {
    isMuted = !isMuted;
    localStorage.setItem("flappyMuted", String(isMuted));
}

function togglePause() {
    if (gameOver) return;

    if (!isPaused) {
        isPaused = true;
        resumeCountdownMs = 0;
    } else {
        isPaused = false;
        resumeCountdownMs = resumeCountdownDurationMs;
    }
    lastFrameTime = performance.now();
}

function getCanvasPoint(clientX, clientY) {
    const rect = board.getBoundingClientRect();
    const scaleX = board.width / rect.width;
    const scaleY = board.height / rect.height;
    return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY
    };
}

function isInsideBox(pt, box) {
    return (
        pt.x >= box.x &&
        pt.x <= box.x + box.width &&
        pt.y >= box.y &&
        pt.y <= box.y + box.height
    );
}

function drawHudButtons() {
    context.save();
    context.font = "bold 12px monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";

    // Sound button
    context.fillStyle = "rgba(0, 0, 0, 0.58)";
    context.fillRect(soundBtn.x, soundBtn.y, soundBtn.width, soundBtn.height);
    context.strokeStyle = "rgba(255, 255, 255, 0.45)";
    context.lineWidth = 1.5;
    context.strokeRect(soundBtn.x, soundBtn.y, soundBtn.width, soundBtn.height);
    context.fillStyle = isMuted ? "#ff9e9e" : "#ffffff";
    context.fillText(isMuted ? "MUTE" : "SOUND", soundBtn.x + soundBtn.width / 2, soundBtn.y + soundBtn.height / 2 + 0.5);

    // Pause button (disabled visually during game over)
    context.fillStyle = gameOver ? "rgba(0, 0, 0, 0.3)" : "rgba(0, 0, 0, 0.58)";
    context.fillRect(pauseBtn.x, pauseBtn.y, pauseBtn.width, pauseBtn.height);
    context.strokeStyle = gameOver ? "rgba(255, 255, 255, 0.2)" : "rgba(255, 255, 255, 0.45)";
    context.strokeRect(pauseBtn.x, pauseBtn.y, pauseBtn.width, pauseBtn.height);
    context.fillStyle = gameOver ? "rgba(255, 255, 255, 0.4)" : "#ffffff";
    context.fillText(isPaused ? "RESUME" : "PAUSE", pauseBtn.x + pauseBtn.width / 2, pauseBtn.y + pauseBtn.height / 2 + 0.5);

    context.restore();
}

function drawSceneObjects() {
    // Draw bird in current position
    if (birdImg.complete) {
        context.drawImage(birdImg, bird.x, bird.y, bird.width, bird.height);
    }

    // Draw pipes in current position
    for (let i = 0; i < pipeArray.length; i++) {
        const pipe = pipeArray[i];
        if (pipe.img.complete) {
            context.drawImage(pipe.img, pipe.x, pipe.y, pipe.width, pipe.height);
        }
    }

    // Live score with pop animation + outline
    context.save();
    context.translate(28, 46);
    context.scale(scorePopScale, scorePopScale);
    context.textAlign = "left";
    context.font = "bold 36px monospace";
    context.lineWidth = 5;
    context.strokeStyle = "rgba(0, 0, 0, 0.75)";
    context.fillStyle = "#ffffff";
    const scoreText = String(displayedScore);
    context.strokeText(scoreText, 0, 0);
    context.fillText(scoreText, 0, 0);
    context.restore();
}

function drawPauseOverlay() {
    context.save();
    // Light translucent tint so bird and pipes remain clearly visible
    context.fillStyle = "rgba(0, 0, 0, 0.32)";
    context.fillRect(0, 0, board.width, board.height);

    context.textAlign = "center";
    context.lineWidth = 5;
    context.strokeStyle = "rgba(0, 0, 0, 0.8)";
    context.fillStyle = "#ffffff";
    context.font = "bold 36px monospace";
    context.strokeText("PAUSED", board.width / 2, 240);
    context.fillText("PAUSED", board.width / 2, 240);

    context.font = "bold 15px monospace";
    context.strokeText("Tap RESUME or press P", board.width / 2, 280);
    context.fillText("Tap RESUME or press P", board.width / 2, 280);
    context.restore();
}

function drawCountdownOverlay() {
    const step = Math.ceil(resumeCountdownMs / (resumeCountdownDurationMs / 3));
    const label = String(Math.max(1, step));

    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.2)";
    context.fillRect(0, 0, board.width, board.height);

    context.textAlign = "center";
    context.lineWidth = 6;
    context.strokeStyle = "rgba(0, 0, 0, 0.85)";
    context.fillStyle = "#ffeb3b";
    context.font = "bold 64px monospace";
    context.strokeText(label, board.width / 2, board.height / 2);
    context.fillText(label, board.width / 2, board.height / 2);

    context.font = "bold 15px monospace";
    context.fillStyle = "#ffffff";
    context.strokeText("GET READY", board.width / 2, board.height / 2 + 42);
    context.fillText("GET READY", board.width / 2, board.height / 2 + 42);
    context.restore();
}

function update(timestamp) {
    requestAnimationFrame(update);

    if (!lastFrameTime) {
        lastFrameTime = timestamp;
    }
    const rawDt = (timestamp - lastFrameTime) / 1000;
    lastFrameTime = timestamp;
    const dt = Math.min(rawDt, 0.05);

    if (gameOver) {
        drawGameOverScreen();
        drawHudButtons();
        return;
    }

    // If paused, render frozen scene + translucent overlay so bird stays visible
    if (isPaused) {
        context.clearRect(0, 0, board.width, board.height);
        drawSceneObjects();
        drawPauseOverlay();
        drawHudButtons();
        return;
    }

    // If resuming, hold physics for 3-2-1 countdown so player is ready
    if (resumeCountdownMs > 0) {
        resumeCountdownMs = Math.max(0, resumeCountdownMs - dt * 1000);
        context.clearRect(0, 0, board.width, board.height);
        drawSceneObjects();
        drawCountdownOverlay();
        drawHudButtons();
        return;
    }

    // Decay screen shake & score pop
    if (shakeTimerMs > 0) {
        shakeTimerMs = Math.max(0, shakeTimerMs - dt * 1000);
    }
    scorePopScale += (1 - scorePopScale) * Math.min(1, dt * 14);

    // Spawn pipes using active elapsed time (freezes cleanly on pause & countdown)
    pipeSpawnTimerMs += dt * 1000;
    if (pipeSpawnTimerMs >= pipeSpawnIntervalMs) {
        pipeSpawnTimerMs -= pipeSpawnIntervalMs;
        placePipes();
    }

    context.save();
    if (shakeTimerMs > 0) {
        const mag = (shakeTimerMs / 160) * 5;
        const dx = (Math.random() * 2 - 1) * mag;
        const dy = (Math.random() * 2 - 1) * mag;
        context.translate(dx, dy);
    }

    context.clearRect(-10, -10, board.width + 20, board.height + 20);

    // Bird physics
    velocityY += gravityPerSec * dt;
    bird.y = Math.max(bird.y + velocityY * dt, 0);

    // Ground collision
    if (bird.y + bird.height >= board.height) {
        bird.y = board.height - bird.height;
        triggerGameOver();
    }

    // Move pipes and check score/collisions
    for (let i = 0; i < pipeArray.length; i++) {
        const pipe = pipeArray[i];
        pipe.x += pipeSpeedPerSec * dt;

        // Increment score once per pipe pair (0.5 per pipe = 1 per pair)
        if (!pipe.passed && bird.x > pipe.x + pipe.width) {
            score += 0.5;
            pipe.passed = true;

            const wholeScore = Math.floor(score);
            if (wholeScore > displayedScore) {
                displayedScore = wholeScore;
                scorePopScale = 1.25;
                playScoreSound();
            }
        }

        if (detectCollision(bird, pipe)) {
            triggerGameOver();
        }
    }

    // Remove off-screen pipes
    while (pipeArray.length > 0 && pipeArray[0].x < -pipeWidth) {
        pipeArray.shift();
    }

    drawSceneObjects();
    context.restore();

    // Always draw interactive buttons on top
    drawHudButtons();
}

function triggerGameOver() {
    if (gameOver) return;
    gameOver = true;
    isPaused = false;
    resumeCountdownMs = 0;
    gameOverTimestamp = performance.now();
    shakeTimerMs = 160;
    playHitSound();
    checkHighScore();
}

function placePipes() {
    if (gameOver || isPaused || resumeCountdownMs > 0) return;

    const randomPipeY = -pipeHeight / 4 - Math.random() * (pipeHeight / 2);
    const openingSpace = board.height / 4;

    const topPipe = {
        img: topPipeImg,
        x: boardWidth,
        y: randomPipeY,
        width: pipeWidth,
        height: pipeHeight,
        passed: false
    };

    const bottomPipe = {
        img: bottomPipeImg,
        x: boardWidth,
        y: randomPipeY + pipeHeight + openingSpace,
        width: pipeWidth,
        height: pipeHeight,
        passed: false
    };

    pipeArray.push(topPipe, bottomPipe);
}

function handlePointerInput(e) {
    let clientX;
    let clientY;

    if (e.type === "touchstart") {
        e.preventDefault();
        const touch = e.touches[0];
        if (!touch) return;
        clientX = touch.clientX;
        clientY = touch.clientY;
    } else {
        clientX = e.clientX;
        clientY = e.clientY;
    }

    const pt = getCanvasPoint(clientX, clientY);

    if (isInsideBox(pt, soundBtn)) {
        toggleMute();
        return;
    }

    if (!gameOver && isInsideBox(pt, pauseBtn)) {
        togglePause();
        return;
    }

    if (isPaused || resumeCountdownMs > 0) {
        return;
    }

    moveBird();
}

function handleInput(e) {
    if (["Space", "ArrowUp", "ArrowDown", "KeyX"].includes(e.code)) {
        e.preventDefault();
    }

    if (e.code === "KeyM") {
        toggleMute();
        return;
    }

    if (e.code === "KeyP" || e.code === "Escape") {
        togglePause();
        return;
    }

    if (isPaused || resumeCountdownMs > 0) {
        return;
    }

    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyX") {
        moveBird();
    }
}

function moveBird() {
    if (gameOver) {
        if (performance.now() - gameOverTimestamp < restartCooldownMs) {
            return;
        }
        bird.y = birdY;
        pipeArray = [];
        pipeSpawnTimerMs = 0;
        score = 0;
        displayedScore = 0;
        scorePopScale = 1;
        velocityY = 0;
        isPaused = false;
        resumeCountdownMs = 0;
        gameOver = false;
        lastFrameTime = performance.now();
        return;
    }

    velocityY = jumpVelocity;
    playJumpSound();
}

function checkHighScore() {
    const finalScore = Math.floor(score);
    if (finalScore > highScore) {
        highScore = finalScore;
        localStorage.setItem("flappyHighScore", String(highScore));
    }
}

function drawGameOverScreen() {
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.65)";
    context.fillRect(0, 0, board.width, board.height);

    context.textAlign = "center";

    context.fillStyle = "#ffffff";
    context.font = "bold 38px monospace";
    context.fillText("GAME OVER", board.width / 2, 180);

    context.font = "20px monospace";
    context.fillText("Score: " + displayedScore, board.width / 2, 250);
    context.fillText("High Score: " + highScore, board.width / 2, 295);

    context.font = "bold 24px monospace";
    context.fillText("RESTART?", board.width / 2, 380);

    context.font = "16px monospace";
    context.fillStyle = "#dddddd";
    context.fillText("(Press Space or Click)", board.width / 2, 415);

    context.font = "13px monospace";
    context.fillStyle = "#bbbbbb";
    context.fillText("Press M for sound, P to pause", board.width / 2, 450);

    context.font = "16px monospace";
    context.fillStyle = "rgba(255, 255, 255, 0.35)";
    context.fillText("Made by Qasim Ali", board.width / 2, 520);
    context.restore();
}

function detectCollision(a, b) {
    return (
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y
    );
}