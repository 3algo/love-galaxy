
import * as THREE from "three";

const container = document.getElementById("universe");
const intro = document.getElementById("intro");
const startButton = document.getElementById("startButton");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030108);
scene.fog = new THREE.FogExp2(0x030108, 0.012);

const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    1500
);

camera.position.set(0, 2, 20);

const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;

container.appendChild(renderer.domElement);

const clock = new THREE.Clock();

let mode = "intro";
let tunnelParticles = null;
let tunnelGroup = null;
let galaxyGroup = null;
let transitionProgress = 0;
let cameraAngle = 0;
let dragging = false;
let previousX = 0;
let previousY = 0;
let targetRotationX = 0;
let targetRotationY = 0;

// ---------- ЗВЁЗДЫ ----------

function createStars() {
    const count = 5000;
    const positions = [];
    const colors = [];

    for (let i = 0; i < count; i++) {
        positions.push(
            (Math.random() - 0.5) * 900,
            (Math.random() - 0.5) * 900,
            (Math.random() - 0.5) * 900
        );

        const color = new THREE.Color();
        color.setHSL(
            0.65 + Math.random() * 0.2,
            0.5,
            0.5 + Math.random() * 0.5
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

    const material = new THREE.PointsMaterial({
        size: 0.7,
        vertexColors: true,
        transparent: true,
        opacity: 0.9
    });

    return new THREE.Points(geometry, material);
}

// ---------- ЧЁРНАЯ ДЫРА ----------

function createBlackHole() {
    galaxyGroup = new THREE.Group();
    scene.add(galaxyGroup);

    const core = new THREE.Mesh(
        new THREE.SphereGeometry(3, 64, 64),
        new THREE.MeshBasicMaterial({ color: 0x000000 })
    );

    galaxyGroup.add(core);

    const glow = new THREE.Mesh(
        new THREE.SphereGeometry(3.15, 64, 64),
        new THREE.MeshBasicMaterial({
            color: 0x7e31a6,
            transparent: true,
            opacity: 0.12,
            side: THREE.BackSide
        })
    );

    galaxyGroup.add(glow);

    // Светящиеся частицы аккреционного диска
    for (let ring = 0; ring < 5; ring++) {
        const particles = 1400;
        const positions = [];
        const colors = [];

        for (let i = 0; i < particles; i++) {
            const angle = Math.random() * Math.PI * 2;
            const radius = 3.5 + Math.random() * 5.5;
            const thickness = (Math.random() - 0.5) * 0.35;

            positions.push(
                Math.cos(angle) * radius,
                thickness + ring * 0.06,
                Math.sin(angle) * radius
            );

            const color = new THREE.Color();
            color.setHSL(
                0.78 + Math.random() * 0.18,
                0.9,
                0.55 + Math.random() * 0.4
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

        const material = new THREE.PointsMaterial({
            size: 0.09 + ring * 0.015,
            vertexColors: true,
            transparent: true,
            opacity: 0.8
        });

        const disk = new THREE.Points(geometry, material);
        disk.rotation.x = 0.35 + ring * 0.12;
        disk.userData.speed = (ring % 2 ? -1 : 1) * (0.08 + ring * 0.015);

        galaxyGroup.add(disk);
    }

    const light = new THREE.PointLight(0xd85cff, 120, 40);
    light.position.set(0, 4, 0);
    galaxyGroup.add(light);
}

// ---------- ТОННЕЛЬ ----------

function createTunnel() {
    tunnelGroup = new THREE.Group();
    scene.add(tunnelGroup);

    const count = 4500;
    const positions = [];

    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = 3 + Math.random() * 22;
        const depth = -Math.random() * 120;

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

    const material = new THREE.PointsMaterial({
        color: 0xd995ff,
        size: 0.12,
        transparent: true,
        opacity: 0.9
    });

    tunnelParticles = new THREE.Points(geometry, material);
    tunnelGroup.add(tunnelParticles);

    const secondStars = createStars();
    tunnelGroup.add(secondStars);

    tunnelGroup.visible = false;
}

// ---------- ЗАПУСК ПУТЕШЕСТВИЯ ----------

function startJourney() {
    if (mode !== "intro") return;

    mode = "tunnel";
    tunnelGroup.visible = true;

    intro.style.opacity = "0";
    intro.style.visibility = "hidden";

    container.style.opacity = "1";

    camera.position.set(0, 0, 20);
    camera.rotation.set(0, 0, 0);

    transitionProgress = 0;
}

// ---------- ПЕРЕХОД К ГАЛАКТИКЕ ----------

function enterGalaxy() {
    mode = "galaxy";

    // Полностью удаляем объекты тоннеля.
    // Вращение галактики больше не связано с ним.
    scene.remove(tunnelGroup);
    tunnelGroup.traverse(object => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) {
            if (Array.isArray(object.material)) {
                object.material.forEach(m => m.dispose());
            } else {
                object.material.dispose();
            }
        }
    });

    tunnelGroup = null;
    tunnelParticles = null;

    camera.position.set(0, 3, 20);
    camera.lookAt(0, 0, 0);
}

// ---------- УПРАВЛЕНИЕ ----------

renderer.domElement.addEventListener("pointerdown", event => {
    if (mode !== "galaxy") return;

    dragging = true;
    previousX = event.clientX;
    previousY = event.clientY;
});

window.addEventListener("pointerup", () => {
    dragging = false;
});

window.addEventListener("pointermove", event => {
    if (!dragging || mode !== "galaxy") return;

    const dx = event.clientX - previousX;
    const dy = event.clientY - previousY;

    targetRotationY += dx * 0.004;
    targetRotationX += dy * 0.003;

    targetRotationX = THREE.MathUtils.clamp(
        targetRotationX,
        -0.8,
        0.8
    );

    previousX = event.clientX;
    previousY = event.clientY;
});

// ---------- АНИМАЦИЯ ----------

function animate() {
    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    if (mode === "tunnel") {
        transitionProgress += delta;

        const positions = tunnelParticles.geometry.attributes.position;

        for (let i = 0; i < positions.count; i++) {
            let z = positions.getZ(i);
            z += delta * (35 + transitionProgress * 15);

            if (z > 20) {
                z = -120 - Math.random() * 30;
            }

            positions.setZ(i, z);
        }

        positions.needsUpdate = true;

        camera.position.z -= delta * (8 + transitionProgress * 2);

        tunnelGroup.rotation.z += delta * 0.12;

        if (transitionProgress > 6) {
            enterGalaxy();
        }
    }

    if (mode === "galaxy") {
        galaxyGroup.rotation.y += delta * 0.08;

        galaxyGroup.rotation.x +=
            (targetRotationX - galaxyGroup.rotation.x) * 0.04;

        galaxyGroup.rotation.y +=
            (targetRotationY - galaxyGroup.rotation.y) * 0.04;

        galaxyGroup.children.forEach(object => {
            if (object.userData.speed) {
                object.rotation.y += delta * object.userData.speed;
            }
        });

        const pulse = 1 + Math.sin(elapsed * 1.5) * 0.015;
        galaxyGroup.scale.setScalar(pulse);
    }

    renderer.render(scene, camera);
}

// ---------- ИНИЦИАЛИЗАЦИЯ ----------

scene.add(createStars());
createBlackHole();
createTunnel();

startButton.addEventListener("click", startJourney);

animate();

window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
});
