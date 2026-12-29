
import * as THREE from "three";

// ==========================================
// НАСТРОЙКИ
// ==========================================

const container = document.getElementById("universe");
const intro = document.getElementById("intro");
const startButton = document.getElementById("startButton");

if (!container || !intro || !startButton) {
    throw new Error("Не найдены необходимые элементы HTML.");
}

const isMobile = window.matchMedia("(max-width: 768px)").matches;

const SETTINGS = {
    pixelRatio: isMobile ? 1 : 1.5,
    stars: isMobile ? 1200 : 2600,
    tunnelParticles: isMobile ? 900 : 1800,
    spiralParticles: isMobile ? 1200 : 2200,
    heartParticles: isMobile ? 1800 : 3200
};

// ==========================================
// СОСТОЯНИЕ
// ==========================================

let mode = "intro";
let journeyTime = 0;
let arrivalTime = 0;

let tunnelGroup;
let galaxyGroup;
let tunnelParticles;

const clock = new THREE.Clock();

// ==========================================
// THREE.JS
// ==========================================

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020006);

const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    1200
);

camera.position.set(0, 0, 150);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: "high-performance"
});

renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, SETTINGS.pixelRatio)
);

renderer.setSize(window.innerWidth, window.innerHeight);

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;

container.appendChild(renderer.domElement);

// ==========================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ==========================================

function createMaterial(parameters) {
    return new THREE.PointsMaterial({
        ...parameters,
        transparent: true,
        depthWrite: false
    });
}

function setGroupOpacity(group, opacity) {
    group.traverse(object => {
        if (!object.material) return;

        const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];

        materials.forEach(material => {
            if (material.transparent) {
                material.opacity = opacity;
            }
        });
    });
}

function disposeGroup(group) {
    group.traverse(object => {
        if (object.geometry) {
            object.geometry.dispose();
        }

        if (object.material) {
            const materials = Array.isArray(object.material)
                ? object.material
                : [object.material];

            materials.forEach(material => material.dispose());
        }
    });

    scene.remove(group);
}

function smoothStep(value) {
    return value * value * (3 - 2 * value);
}

// ==========================================
// ЗВЁЗДЫ
// ==========================================

function createStars() {
    const positions = [];
    const colors = [];

    for (let i = 0; i < SETTINGS.stars; i++) {
        const x = (Math.random() - 0.5) * 600;
        const y = (Math.random() - 0.5) * 600;
        const z = (Math.random() - 0.5) * 600;

        positions.push(x, y, z);

        const color = new THREE.Color();

        const palette = [
            0xaaaaff,
            0xffb5e8,
            0x9ccaff,
            0xffffff
        ];

        color.setHex(
            palette[Math.floor(Math.random() * palette.length)]
        );

        colors.push(color.r, color.g, color.b);
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );

    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3)
    );

    const material = createMaterial({
        size: 0.75,
        vertexColors: true,
        opacity: 0.85
    });

    return new THREE.Points(geometry, material);
}

// ==========================================
// СПИРАЛЬНЫЕ РУКАВА
// ==========================================

function createSpiralArm(armIndex) {
    const positions = [];
    const colors = [];

    const count = SETTINGS.spiralParticles;

    for (let i = 0; i < count; i++) {
        const progress = Math.random();

        const radius = 0.8 + progress * 7.5;

        const angle =
            progress * Math.PI * 4.5 +
            armIndex * Math.PI +
            (Math.random() - 0.5) * 0.35;

        const spread = 0.25 + progress * 0.35;

        const x =
            Math.cos(angle) * radius +
            (Math.random() - 0.5) * spread;

        const y =
            Math.sin(angle) * radius +
            (Math.random() - 0.5) * spread;

        const z = (Math.random() - 0.5) * 0.35;

        positions.push(x, y, z);

        const color = new THREE.Color();

        color.setHSL(
            0.77 + Math.random() * 0.1,
            0.85,
            0.45 + Math.random() * 0.35
        );

        colors.push(color.r, color.g, color.b);
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );

    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3)
    );

    const material = createMaterial({
        size: 0.11,
        vertexColors: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending
    });

    return new THREE.Points(geometry, material);
}

// ==========================================
// ОБЪЁМНОЕ СЕРДЦЕ
// ==========================================

function createHeart() {
    const positions = [];
    const colors = [];

    for (let i = 0; i < SETTINGS.heartParticles; i++) {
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
            (Math.random() - 0.5) * 0.9
        );

        const color = new THREE.Color();

        color.setHSL(
            0.87 + Math.random() * 0.08,
            0.9,
            0.55 + Math.random() * 0.3
        );

        colors.push(color.r, color.g, color.b);
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );

    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3)
    );

    const material = createMaterial({
        size: 0.055,
        vertexColors: true,
        opacity: 1,
        blending: THREE.AdditiveBlending
    });

    const heart = new THREE.Points(geometry, material);

    heart.position.set(0, 0, 3.2);

    heart.userData.isHeart = true;

    return heart;
}

// ==========================================
// ЧЁРНАЯ ДЫРА И АККРЕЦИОННЫЙ ДИСК
// ==========================================

function createBlackHole() {
    const core = new THREE.Mesh(
        new THREE.SphereGeometry(2.5, 48, 48),
        new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: 1
        })
    );

    galaxyGroup.add(core);

    // Внутреннее свечение
    const innerGlow = new THREE.Mesh(
        new THREE.SphereGeometry(2.7, 48, 48),
        new THREE.MeshBasicMaterial({
            color: 0x7d1b9e,
            transparent: true,
            opacity: 0.2,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending
        })
    );

    galaxyGroup.add(innerGlow);

    // Основные светящиеся кольца
    const rings = [
        { radius: 3.5, tube: 0.32, color: 0xff55d9, opacity: 0.75 },
        { radius: 4.2, tube: 0.24, color: 0xc13dff, opacity: 0.55 },
        { radius: 5.0, tube: 0.18, color: 0x7c46ff, opacity: 0.4 },
        { radius: 5.9, tube: 0.12, color: 0xff83d9, opacity: 0.3 }
    ];

    rings.forEach((data, index) => {
        const geometry = new THREE.TorusGeometry(
            data.radius,
            data.tube,
            16,
            120
        );

        const material = new THREE.MeshBasicMaterial({
            color: data.color,
            transparent: true,
            opacity: data.opacity,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });

        const ring = new THREE.Mesh(geometry, material);

        ring.rotation.x = 0.15 + index * 0.08;
        ring.rotation.y = 0.1;

        ring.userData.ringSpeed = (index % 2 ? -1 : 1) * 0.025;

        galaxyGroup.add(ring);
    });

    // Центральное свечение
    const light = new THREE.PointLight(0xe35bff, 25, 30);
    light.position.set(0, 0, 1);

    galaxyGroup.add(light);
}

// ==========================================
// ГАЛАКТИКА
// ==========================================

function createGalaxy() {
    galaxyGroup = new THREE.Group();

    galaxyGroup.visible = false;
    galaxyGroup.scale.setScalar(0.82);

    scene.add(galaxyGroup);

    galaxyGroup.add(createStars());

    createBlackHole();

    // Спиральные рукава
    const arm1 = createSpiralArm(0);
    const arm2 = createSpiralArm(1);

    galaxyGroup.add(arm1);
    galaxyGroup.add(arm2);

    // Сердце
    const heart = createHeart();

    galaxyGroup.add(heart);

    // Небольшой наклон всей галактики
    galaxyGroup.rotation.x = -0.12;
    galaxyGroup.rotation.z = 0.08;

    // Скрываем всю сцену до прибытия
    setGroupOpacity(galaxyGroup, 0);
}

// ==========================================
// ТУННЕЛЬ
// ==========================================

function createTunnel() {
    tunnelGroup = new THREE.Group();

    const positions = [];

    for (let i = 0; i < SETTINGS.tunnelParticles; i++) {
        const angle = Math.random() * Math.PI * 2;

        const radius = 4 + Math.random() * 17;
        const depth = Math.random() * 135;

        positions.push(
            Math.cos(angle) * radius,
            Math.sin(angle) * radius,
            depth
        );
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );

    const material = createMaterial({
        color: 0xdba1ff,
        size: 0.13,
        opacity: 0.85,
        blending: THREE.AdditiveBlending
    });

    tunnelParticles = new THREE.Points(geometry, material);

    tunnelGroup.add(tunnelParticles);

    scene.add(tunnelGroup);

    tunnelGroup.visible = false;
}

// ==========================================
// НАЧАЛО ПУТЕШЕСТВИЯ
// ==========================================

function startJourney() {
    if (mode !== "intro") return;

    mode = "tunnel";
    journeyTime = 0;

    startButton.disabled = true;

    tunnelGroup.visible = true;

    intro.style.opacity = "0";
    intro.style.visibility = "hidden";

    container.style.opacity = "1";

    camera.position.set(0, 0, 150);
    camera.lookAt(0, 0, 0);
}

// ==========================================
// ПЛАВНОЕ ПРИБЫТИЕ
// ==========================================

function beginArrival() {
    mode = "arrival";
    arrivalTime = 0;

    galaxyGroup.visible = true;

    setGroupOpacity(galaxyGroup, 0);

    camera.position.set(0, 0, 25);
    camera.lookAt(0, 0, 0);
}

function finishArrival() {
    disposeGroup(tunnelGroup);

    tunnelGroup = null;
    tunnelParticles = null;

    mode = "galaxy";
}

// ==========================================
// АНИМАЦИЯ
// ==========================================

function animate() {
    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.04);
    const elapsed = clock.elapsedTime;

    // --------------------------------------
    // ТУННЕЛЬ
    // --------------------------------------

    if (mode === "tunnel") {
        journeyTime += delta;

        const progress = Math.min(journeyTime / 5, 1);
        const eased = smoothStep(progress);

        // Камера летит к галактике
        camera.position.z = THREE.MathUtils.lerp(
            150,
            25,
            eased
        );

        camera.lookAt(0, 0, 0);

        tunnelGroup.rotation.z += delta * 0.08;

        // Немного усиливаем скорость движения
        tunnelGroup.position.z = Math.sin(elapsed * 2) * 0.15;

        if (progress >= 1) {
            beginArrival();
        }
    }

    // --------------------------------------
    // ПРИБЫТИЕ
    // --------------------------------------

    if (mode === "arrival") {
        arrivalTime += delta;

        const progress = Math.min(arrivalTime / 2.5, 1);
        const eased = smoothStep(progress);

        // Галактика постепенно проявляется
        setGroupOpacity(galaxyGroup, eased);

        galaxyGroup.scale.setScalar(
            THREE.MathUtils.lerp(0.82, 1, eased)
        );

        // Туннель растворяется
        setGroupOpacity(
            tunnelGroup,
            1 - eased
        );

        camera.position.z = THREE.MathUtils.lerp(
            25,
            19,
            eased
        );

        camera.lookAt(0, 0, 0);

        if (progress >= 1) {
            finishArrival();
        }
    }

    // --------------------------------------
    // ГАЛАКТИКА
    // --------------------------------------

    if (mode === "galaxy") {
        galaxyGroup.rotation.y += delta * 0.035;

        galaxyGroup.children.forEach(object => {
            if (object.userData.ringSpeed) {
                object.rotation.z +=
                    delta * object.userData.ringSpeed;
            }

            if (object.userData.isHeart) {
                object.rotation.z =
                    Math.sin(elapsed * 0.5) * 0.035;

                const pulse =
                    1 + Math.sin(elapsed * 1.7) * 0.025;

                object.scale.setScalar(pulse);
            }
        });

        const pulse =
            1 + Math.sin(elapsed * 0.8) * 0.008;

        galaxyGroup.scale.setScalar(pulse);
    }

    renderer.render(scene, camera);
}

// ==========================================
// ОБРАБОТКА ОШИБОК WEBGL
// ==========================================

renderer.domElement.addEventListener(
    "webglcontextlost",
    event => {
        event.preventDefault();

        mode = "error";

        console.error(
            "WebGL-контекст потерян. Возможно, браузеру не хватило ресурсов."
        );
    }
);

// ==========================================
// ИНИЦИАЛИЗАЦИЯ
// ==========================================

createGalaxy();
createTunnel();

startButton.addEventListener("click", startJourney);

animate();

// ==========================================
// ИЗМЕНЕНИЕ РАЗМЕРА ОКНА
// ==========================================

window.addEventListener("resize", () => {
    camera.aspect =
        window.innerWidth / window.innerHeight;

    camera.updateProjectionMatrix();

    renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, SETTINGS.pixelRatio)
    );

    renderer.setSize(
        window.innerWidth,
        window.innerHeight
    );
});
