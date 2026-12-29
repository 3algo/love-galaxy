import * as THREE from "three";

// ============================================
// ЭЛЕМЕНТЫ СТРАНИЦЫ
// ============================================

const container = document.getElementById("universe");
const intro = document.getElementById("intro");
const startButton = document.getElementById("startButton");

if (!container || !intro || !startButton) {
    throw new Error("Не найдены элементы страницы.");
}

const mobile = window.matchMedia("(max-width: 768px)").matches;

const CONFIG = {
    pixelRatio: mobile ? 1 : 1.5,
    stars: mobile ? 1300 : 2400,
    tunnel: mobile ? 850 : 1500,
    disk: mobile ? 2600 : 4800,
    spiral: mobile ? 1000 : 1800,
    heart: mobile ? 1500 : 2600
};

// ============================================
// СОСТОЯНИЕ
// ============================================

let mode = "intro";
let journeyTime = 0;
let arrivalTime = 0;

let tunnelGroup;
let galaxyGroup;
let tunnelPoints;

let cameraRadius = 20;
let cameraYaw = 0;
let cameraPitch = 0.08;

let dragging = false;
let previousX = 0;
let previousY = 0;

const pointers = new Map();
let previousPinchDistance = 0;

const clock = new THREE.Clock();

// ============================================
// СЦЕНА
// ============================================

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020006);
scene.fog = new THREE.FogExp2(0x020006, 0.002);

const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    1200
);

const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: "high-performance"
});

renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, CONFIG.pixelRatio)
);

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;

renderer.domElement.style.touchAction = "none";
container.appendChild(renderer.domElement);

// ============================================
// ТЕКСТУРА МЯГКОЙ ЧАСТИЦЫ
// ============================================

function createGlowTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;

    const ctx = canvas.getContext("2d");

    const gradient = ctx.createRadialGradient(
        64, 64, 0,
        64, 64, 64
    );

    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.15, "rgba(255,220,255,0.95)");
    gradient.addColorStop(0.4, "rgba(220,100,255,0.4)");
    gradient.addColorStop(1, "rgba(150,50,255,0)");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    return texture;
}

const glowTexture = createGlowTexture();

// ============================================
// СОЗДАНИЕ СВЕТЯЩИХСЯ ЧАСТИЦ
// ============================================

function createParticleMaterial(size, opacity = 1) {
    return new THREE.PointsMaterial({
        map: glowTexture,
        size,
        vertexColors: true,
        transparent: true,
        opacity,
        alphaTest: 0.01,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true
    });
}

function makePoints(positions, colors, size, opacity = 1) {
    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );

    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3)
    );

    const points = new THREE.Points(
        geometry,
        createParticleMaterial(size, opacity)
    );

    return points;
}

// ============================================
// ЗВЁЗДНОЕ НЕБО
// ============================================

function createStars() {
    const positions = [];
    const colors = [];

    const palette = [
        0xffffff,
        0xaecaff,
        0xe7baff,
        0xffb5dc
    ];

    for (let i = 0; i < CONFIG.stars; i++) {
        positions.push(
            (Math.random() - 0.5) * 550,
            (Math.random() - 0.5) * 550,
            (Math.random() - 0.5) * 550
        );

        const color = new THREE.Color(
            palette[Math.floor(Math.random() * palette.length)]
        );

        colors.push(color.r, color.g, color.b);
    }

    return makePoints(positions, colors, 0.65, 0.8);
}

// ============================================
// АККРЕЦИОННЫЙ ДИСК
// ============================================

function createAccretionDisk() {
    const positions = [];
    const colors = [];

    for (let i = 0; i < CONFIG.disk; i++) {
        const angle = Math.random() * Math.PI * 2;

        // Большая часть вещества находится ближе к центру
        const random = Math.random();
        const radius = 2.8 + Math.pow(random, 1.5) * 6.2;

        const thickness = (Math.random() - 0.5) *
            (0.12 + radius * 0.055);

        positions.push(
            Math.cos(angle) * radius,
            Math.sin(angle) * radius,
            thickness
        );

        const color = new THREE.Color();

        const heat = Math.max(
            0,
            1 - (radius - 2.8) / 6.2
        );

        color.setHSL(
            0.82 + Math.random() * 0.11,
            0.85,
            0.45 + heat * 0.3 + Math.random() * 0.15
        );

        colors.push(color.r, color.g, color.b);
    }

    const disk = makePoints(
        positions,
        colors,
        0.3,
        0.95
    );

    disk.rotation.x = 0.95;
    disk.userData.disk = true;

    return disk;
}

// ============================================
// ДОПОЛНИТЕЛЬНЫЕ ПОТОКИ ГАЗА
// ============================================

function createGasStream(radius, count, colorHue, direction) {
    const positions = [];
    const colors = [];

    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;

        const r = radius + (Math.random() - 0.5) * 0.7;
        const height = (Math.random() - 0.5) * 0.35;

        positions.push(
            Math.cos(angle) * r,
            Math.sin(angle) * r,
            height
        );

        const color = new THREE.Color();

        color.setHSL(
            colorHue + Math.random() * 0.08,
            0.9,
            0.55 + Math.random() * 0.3
        );

        colors.push(color.r, color.g, color.b);
    }

    const stream = makePoints(
        positions,
        colors,
        0.2,
        0.75
    );

    stream.rotation.x = 0.95;
    stream.userData.rotationSpeed = direction;

    return stream;
}

// ============================================
// СПИРАЛЬНЫЕ РУКАВА
// ============================================

function createSpiralArm(armIndex) {
    const positions = [];
    const colors = [];

    for (let i = 0; i < CONFIG.spiral; i++) {
        const progress = Math.random();

        const radius = 1.2 + progress * 9;

        const angle =
            progress * Math.PI * 4.2 +
            armIndex * Math.PI +
            (Math.random() - 0.5) * 0.65;

        const spread = 0.12 + progress * 0.65;

        positions.push(
            Math.cos(angle) * radius +
                (Math.random() - 0.5) * spread,
            Math.sin(angle) * radius +
                (Math.random() - 0.5) * spread,
            (Math.random() - 0.5) * 0.55
        );

        const color = new THREE.Color();

        color.setHSL(
            0.78 + Math.random() * 0.12,
            0.85,
            0.45 + Math.random() * 0.35
        );

        colors.push(color.r, color.g, color.b);
    }

    const arm = makePoints(
        positions,
        colors,
        0.2,
        0.85
    );

    arm.userData.spiral = true;

    return arm;
}

// ============================================
// ОБЪЁМНОЕ СЕРДЦЕ
// ============================================

function createHeart() {
    const positions = [];
    const colors = [];

    for (let i = 0; i < CONFIG.heart; i++) {
        const t = Math.random() * Math.PI * 2;
        const fill = Math.sqrt(Math.random());

        const x = 16 * Math.pow(Math.sin(t), 3);

        const y =
            13 * Math.cos(t) -
            5 * Math.cos(2 * t) -
            2 * Math.cos(3 * t) -
            Math.cos(4 * t);

        const scale = 0.19 * fill;

        positions.push(
            x * scale,
            y * scale,
            (Math.random() - 0.5) * 0.85
        );

        const color = new THREE.Color();

        color.setHSL(
            0.89 + Math.random() * 0.07,
            0.9,
            0.58 + Math.random() * 0.3
        );

        colors.push(color.r, color.g, color.b);
    }

    const heart = makePoints(
        positions,
        colors,
        0.24,
        1
    );

    // Сердце находится перед чёрной дырой
    heart.position.set(0, 0, 3.6);

    heart.userData.heart = true;

    return heart;
}

// ============================================
// ЧЁРНАЯ ДЫРА
// ============================================

function createBlackHole() {
    const core = new THREE.Mesh(
        new THREE.SphereGeometry(2.65, 64, 64),
        new THREE.MeshBasicMaterial({
            color: 0x000000
        })
    );

    galaxyGroup.add(core);

    // Тонкая внешняя корона
    const corona = new THREE.Mesh(
        new THREE.SphereGeometry(2.85, 48, 48),
        new THREE.MeshBasicMaterial({
            color: 0x8c29b6,
            transparent: true,
            opacity: 0.16,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        })
    );

    galaxyGroup.add(corona);

    const disk = createAccretionDisk();
    galaxyGroup.add(disk);

    // Несколько неоднородных потоков вещества
    galaxyGroup.add(
        createGasStream(3.5, 450, 0.91, 0.05)
    );

    galaxyGroup.add(
        createGasStream(5.1, 600, 0.77, -0.035)
    );

    galaxyGroup.add(
        createGasStream(6.8, 500, 0.85, 0.025)
    );

    const light = new THREE.PointLight(
        0xd85cff,
        35,
        35
    );

    light.position.set(0, 1, 1);

    galaxyGroup.add(light);
}

// ============================================
// ГАЛАКТИКА
// ============================================

function createGalaxy() {
    galaxyGroup = new THREE.Group();

    scene.add(galaxyGroup);

    galaxyGroup.add(createStars());

    createBlackHole();

    galaxyGroup.add(createSpiralArm(0));
    galaxyGroup.add(createSpiralArm(1));

    galaxyGroup.add(createHeart());

    galaxyGroup.rotation.x = -0.12;
    galaxyGroup.rotation.z = 0.05;

    galaxyGroup.visible = false;
}

// ============================================
// ТУННЕЛЬ
// ============================================

function createTunnel() {
    tunnelGroup = new THREE.Group();

    const positions = [];
    const colors = [];

    for (let i = 0; i < CONFIG.tunnel; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = 3 + Math.random() * 17;

        positions.push(
            Math.cos(angle) * radius,
            Math.sin(angle) * radius,
            -Math.random() * 180
        );

        const color = new THREE.Color();

        color.setHSL(
            0.77 + Math.random() * 0.1,
            0.8,
            0.65 + Math.random() * 0.25
        );

        colors.push(color.r, color.g, color.b);
    }

    tunnelPoints = makePoints(
        positions,
        colors,
        0.35,
        0.9
    );

    tunnelGroup.add(tunnelPoints);
    scene.add(tunnelGroup);

    tunnelGroup.visible = false;
}

// ============================================
// КАМЕРА
// ============================================

function updateCamera() {
    const x =
        cameraRadius *
        Math.sin(cameraYaw) *
        Math.cos(cameraPitch);

    const y =
        cameraRadius *
        Math.sin(cameraPitch);

    const z =
        cameraRadius *
        Math.cos(cameraYaw) *
        Math.cos(cameraPitch);

    camera.position.set(x, y, z);
    camera.lookAt(0, 0, 0);
}

// ============================================
// ЗАПУСК
// ============================================

function startJourney() {
    if (mode !== "intro") return;

    mode = "tunnel";
    journeyTime = 0;

    startButton.disabled = true;

    intro.style.opacity = "0";
    intro.style.visibility = "hidden";

    container.style.opacity = "1";

    tunnelGroup.visible = true;

    camera.position.set(0, 0, 150);
    camera.lookAt(0, 0, 0);
}

// ============================================
// ПРИБЫТИЕ
// ============================================

function beginArrival() {
    mode = "arrival";
    arrivalTime = 0;

    galaxyGroup.visible = true;

    cameraRadius = 20;
    cameraYaw = 0;
    cameraPitch = 0.08;

    updateCamera();
}

function finishArrival() {
    scene.remove(tunnelGroup);

    tunnelGroup.traverse(object => {
        if (object.geometry) object.geometry.dispose();

        if (object.material) {
            object.material.dispose();
        }
    });

    tunnelGroup = null;
    tunnelPoints = null;

    mode = "galaxy";
}

// ============================================
// УПРАВЛЕНИЕ МЫШЬЮ И ПАЛЬЦАМИ
// ============================================

const canvas = renderer.domElement;

canvas.addEventListener("pointerdown", event => {
    if (mode !== "galaxy") return;

    event.preventDefault();

    pointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY
    });

    canvas.setPointerCapture(event.pointerId);

    if (pointers.size === 1) {
        dragging = true;
        previousX = event.clientX;
        previousY = event.clientY;
    }

    if (pointers.size === 2) {
        dragging = false;

        const points = [...pointers.values()];

        previousPinchDistance = Math.hypot(
            points[0].x - points[1].x,
            points[0].y - points[1].y
        );
    }
});

canvas.addEventListener("pointermove", event => {
    if (mode !== "galaxy") return;
    if (!pointers.has(event.pointerId)) return;

    event.preventDefault();

    pointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY
    });

    if (pointers.size === 1 && dragging) {
        const dx = event.clientX - previousX;
        const dy = event.clientY - previousY;

        cameraYaw -= dx * 0.006;
        cameraPitch += dy * 0.005;

        cameraPitch = THREE.MathUtils.clamp(
            cameraPitch,
            -1.45,
            1.45
        );

        previousX = event.clientX;
        previousY = event.clientY;

        updateCamera();
    }

    if (pointers.size === 2) {
        const points = [...pointers.values()];

        const distance = Math.hypot(
            points[0].x - points[1].x,
            points[0].y - points[1].y
        );

        const difference = distance - previousPinchDistance;

        cameraRadius -= difference * 0.025;

        cameraRadius = THREE.MathUtils.clamp(
            cameraRadius,
            9,
            65
        );

        previousPinchDistance = distance;

        updateCamera();
    }
});

function releasePointer(event) {
    pointers.delete(event.pointerId);

    if (pointers.size === 0) {
        dragging = false;
        previousPinchDistance = 0;
    }

    if (pointers.size === 1) {
        const remaining = [...pointers.values()][0];

        previousX = remaining.x;
        previousY = remaining.y;
        dragging = true;
    }
}

canvas.addEventListener("pointerup", releasePointer);
canvas.addEventListener("pointercancel", releasePointer);

canvas.addEventListener("wheel", event => {
    if (mode !== "galaxy") return;

    event.preventDefault();

    cameraRadius += event.deltaY * 0.025;

    cameraRadius = THREE.MathUtils.clamp(
        cameraRadius,
        9,
        65
    );

    updateCamera();
}, { passive: false });

// ============================================
// АНИМАЦИЯ
// ============================================

function animate() {
    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.04);
    const elapsed = clock.elapsedTime;

    // ПОЛЁТ ЧЕРЕЗ ТУННЕЛЬ
    if (mode === "tunnel") {
        journeyTime += delta;

        const progress = Math.min(journeyTime / 5, 1);
        const eased = progress * progress * (3 - 2 * progress);

        camera.position.z = THREE.MathUtils.lerp(
            150,
            24,
            eased
        );

        camera.lookAt(0, 0, 0);

        const positions =
            tunnelPoints.geometry.attributes.position;

        const speed = 25 + eased * 65;

        for (let i = 0; i < positions.count; i++) {
            let z = positions.getZ(i);

            z += delta * speed;

            if (z > 12) {
                z = -160 - Math.random() * 30;
            }

            positions.setZ(i, z);
        }

        positions.needsUpdate = true;

        tunnelGroup.rotation.z += delta * 0.06;

        if (progress >= 1) {
            beginArrival();
        }
    }

    // ПОЯВЛЕНИЕ ГАЛАКТИКИ
    if (mode === "arrival") {
        arrivalTime += delta;

        const progress = Math.min(arrivalTime / 2.5, 1);
        const eased = progress * progress * (3 - 2 * progress);

        galaxyGroup.scale.setScalar(
            THREE.MathUtils.lerp(0.8, 1, eased)
        );

        // Плавное появление материалов
        galaxyGroup.traverse(object => {
            if (!object.material) return;

            const materials = Array.isArray(object.material)
                ? object.material
                : [object.material];

            materials.forEach(material => {
                if (material.userData.initialOpacity === undefined) {
                    material.userData.initialOpacity =
                        material.opacity;
                }

                material.transparent = true;

                material.opacity =
                    material.userData.initialOpacity * eased;
            });
        });

        cameraRadius = THREE.MathUtils.lerp(
            24,
            20,
            eased
        );

        updateCamera();

        if (progress >= 1) {
            finishArrival();
        }
    }

    // ЖИЗНЬ ГАЛАКТИКИ
    if (mode === "galaxy") {
        galaxyGroup.rotation.y += delta * 0.025;

        galaxyGroup.children.forEach(object => {
            if (object.userData.rotationSpeed) {
                object.rotation.z +=
                    delta * object.userData.rotationSpeed;
            }

            if (object.userData.heart) {
                const pulse =
                    1 + Math.sin(elapsed * 1.7) * 0.035;

                object.scale.setScalar(pulse);

                object.rotation.z =
                    Math.sin(elapsed * 0.45) * 0.025;
            }
        });
    }

    renderer.render(scene, camera);
}

// ============================================
// ОБРАБОТКА ПОТЕРИ WEBGL
// ============================================

canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    mode = "error";

    console.error("Потерян WebGL-контекст.");
});

// ============================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================

createGalaxy();
createTunnel();

startButton.addEventListener("click", startJourney);

animate();

// ============================================
// ИЗМЕНЕНИЕ РАЗМЕРА ОКНА
// ============================================

window.addEventListener("resize", () => {
    camera.aspect =
        window.innerWidth / window.innerHeight;

    camera.updateProjectionMatrix();

    renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, CONFIG.pixelRatio)
    );

    renderer.setSize(
        window.innerWidth,
        window.innerHeight
    );
});
