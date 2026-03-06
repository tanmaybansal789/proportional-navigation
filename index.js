import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';

// ==========================================
// CONFIGURATION
// ==========================================
const PHYSICS_CONFIG = {
    pitchSpeed: 0.09,
    rollSpeed: 0.09,
    yawSpeed: 0.09,
    rotationDamping: 0.93,
    velocityDamping: 0.98,
    accelerationForce: 10
};

class InputHandler {
    constructor() {
        this.inputs = { pitch: 0, roll: 0, yaw: 0, move: 0 };
        window.addEventListener('keydown', (e) => this.handleKey(e.key, 1));
        window.addEventListener('keyup', (e) => this.handleKey(e.key, 0));
    }

    handleKey(key, value) {
        switch (key.toLowerCase()) {
            case 'w': this.inputs.pitch = value; break;
            case 's': this.inputs.pitch = -value; break;
            case 'a': this.inputs.yaw = value; break;
            case 'd': this.inputs.yaw = -value; break;
            case 'q': this.inputs.roll = value; break;
            case 'e': this.inputs.roll = -value; break;
            case ' ': this.inputs.move = value; break;
        }
    }
}

class Aircraft {
    constructor() {
        this.mesh = new THREE.Group();
        this.velocity = new THREE.Vector3();
        this.angularVelocity = new THREE.Vector3();
        this.buildModel();
    }

    buildModel() {
        const material = new THREE.LineBasicMaterial({ color: 0x00ff00 });

        const bodyGeo = new THREE.ConeGeometry(0.5, 2, 4);
        const body = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), material);
        body.position.z = 1.2;
        body.rotation.x = Math.PI / 2;
        body.scale.set(1, 1, 0.5);
        this.mesh.add(body);

        const createWing = (rotationZ) => {
            const wingGeo = new THREE.BoxGeometry(1.5, 0.1, 0.5);
            const wing = new THREE.LineSegments(new THREE.EdgesGeometry(wingGeo), material);
            wing.rotation.z = rotationZ;

            [-0.75, 0.75].forEach(x => {
                const lineGeo = new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(x, 0, 0),
                    new THREE.Vector3(x, 0, 0.75)
                ]);
                wing.add(new THREE.Line(lineGeo, material));
            });
            return wing;
        };

        this.mesh.add(createWing(Math.PI / 6));
        this.mesh.add(createWing(-Math.PI / 6));
    }

    update(inputs, deltaTime) {
        const { quaternion, position } = this.mesh;
        
        const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion);

        this.angularVelocity.x -= inputs.pitch * PHYSICS_CONFIG.pitchSpeed;
        this.angularVelocity.y += inputs.yaw * PHYSICS_CONFIG.yawSpeed;
        this.angularVelocity.z -= inputs.roll * PHYSICS_CONFIG.rollSpeed;
        this.angularVelocity.multiplyScalar(PHYSICS_CONFIG.rotationDamping);

        if (this.angularVelocity.lengthSq() > 0.00001) {
            quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(right, this.angularVelocity.x * deltaTime));
            quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(up, this.angularVelocity.y * deltaTime));
            quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(forward, this.angularVelocity.z * deltaTime));
        }

        if (inputs.move !== 0) {
            const acc = forward.clone().multiplyScalar(inputs.move * PHYSICS_CONFIG.accelerationForce * deltaTime);
            this.velocity.add(acc);
        }

        this.velocity.multiplyScalar(PHYSICS_CONFIG.velocityDamping);
        position.add(this.velocity.clone().multiplyScalar(deltaTime));
    }
}

class Interceptor {
    constructor(targetPosition) {
        this.velocity = new THREE.Vector3();
        this.angularVelocity = new THREE.Vector3();
        this.speed = 6; // Constant speed
        this.buildModel();
        
        // Initialize with velocity towards target
        if (targetPosition) {
            const direction = targetPosition.clone().sub(this.mesh.position).normalize();
            this.velocity = direction.multiplyScalar(this.speed);
        }
    }

    buildModel() {
        const geometry = new THREE.ConeGeometry(0.3, 1.4, 6);
        geometry.rotateX(Math.PI / 2);
        this.mesh = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: 0xff0000 }));
        this.mesh.position.set(0, 0, 0);
    }

    update(aircraft, navigator, deltaTime) {
        const lateralAcc = navigator.calculateLateralAcceleration(this.mesh.position, aircraft.mesh.position, this.velocity, aircraft.velocity);
        
        // Apply lateral acceleration to change direction
        this.velocity.add(lateralAcc.multiplyScalar(deltaTime));
        
        // Maintain constant speed
        this.velocity.normalize().multiplyScalar(this.speed);
        
        // Update position
        this.mesh.position.add(this.velocity.clone().multiplyScalar(deltaTime));

        // Orient towards velocity direction
        if (this.velocity.lengthSq() > 0.00001) {
            const forward = new THREE.Vector3(0, 0, 1);
            const targetDir = this.velocity.clone().normalize();
            const rotationAxis = forward.clone().cross(targetDir).normalize();
            const angle = Math.acos(forward.clone().dot(targetDir));
            this.mesh.setRotationFromAxisAngle(rotationAxis, angle);
        }
    }
}


class LabelManager {
    constructor(scene, camera, onReady) {
        this.scene = scene;
        this.camera = camera;
        this.labels = new Map();
        this.loader = new FontLoader();
        this.font = null;
        this.onReady = onReady;
        
        this.loader.load('assets/Bitcount Grid Single Ink_Regular.json', (font) => {
            this.font = font;
            if (this.onReady) {
                this.onReady();
            }
        });
    }

    createLabel(id, text, color) {
        if (!this.font) return;
        

        const group = new THREE.Group();

        const geometry = new TextGeometry(text, { font: this.font, size: 0.2, height: 0.05, depth: 0.01 });
        geometry.computeBoundingBox();
        const centreOffset = -0.5 * (geometry.boundingBox.max.x - geometry.boundingBox.min.x);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
        mesh.position.x = centreOffset;
        group.add(mesh);
        this.scene.add(group);
        this.labels.set(id, { mesh, centreOffset, group });
    }

    updateLabel(id, position, yOffset = 0.5) {
        const label = this.labels.get(id);
        if (label) {
            label.group.position.set(position.x, position.y + yOffset, position.z);
            label.group.lookAt(this.camera.position);
        }
    }
}

class ProportionalNavigator {
    constructor(navigationConst) {
        this.navigationConst = navigationConst;
    }
    sphericalToCartesian(radius, theta1, theta2) {
        const x = radius * Math.sin(theta1) * Math.cos(theta2);
        const y = radius * Math.sin(theta1) * Math.sin(theta2);
        const z = radius * Math.cos(theta1);
        return new THREE.Vector3(x, y, z);
    }

    calculateLateralAcceleration(pos1, pos2, vel1, vel2) {
        const relativePos = pos2.clone().sub(pos1);
        const relativeVel = vel2.clone().sub(vel1);

        if (relativePos.lengthSq() < 0.00001) {
            return new THREE.Vector3(0, 0, 0);
        }

        // LOS rate (omega) = (r × v) / |r|²
        const losRate = relativePos
                    .clone()
                    .cross(relativeVel)
                    .divideScalar(relativePos.lengthSq());

        // Normalized interceptor velocity (handle zero velocity case)
        const interceptorSpeed = vel1.length();
        const interceptorVelNorm = interceptorSpeed < 0.01 ?
            new THREE.Vector3(1, 0, 0) : // Default forward direction if no velocity
            vel1.clone().divideScalar(interceptorSpeed);

        // Proportional navigation: a = -N * |v_rel| * (v_interceptor_norm × ω)
        const lateralAcc = interceptorVelNorm.cross(losRate)
            .multiplyScalar(-this.navigationConst * relativeVel.length());

        return lateralAcc;
    }
}

class Simulation {
    constructor() {
        this.initScene();
        this.initAxesOverlay();

        this.input = new InputHandler();
        this.aircraft = new Aircraft();
        this.interceptor = new Interceptor(this.aircraft.mesh.position);
        this.ui = new LabelManager(this.scene, this.camera, () => this.initLabels());
        
        this.scene.add(this.aircraft.mesh);
        this.aircraft.mesh.position.set(-3, 0, 0);
        
        this.scene.add(this.interceptor.mesh);
        this.interceptor.mesh.position.set(3, 0, 0);

        this.arrowHelper = new THREE.ArrowHelper(new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,0), 2, 0xffff00);
        this.scene.add(this.arrowHelper);

        this.lastTime = 0;
        this.navigator = new ProportionalNavigator(5);

        this.renderer.setAnimationLoop(time => this.animate(time));

    }

    initScene() {
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
        this.camera.position.set(3, 3, 5);
        
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        document.body.appendChild(this.renderer.domElement);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;

        this.scene.add(new THREE.GridHelper(20, 15));
    }

    initLabels() {
        this.ui.createLabel('aircraft', 'AIRCRAFT', 0x00aa00);
        this.ui.createLabel('interceptor', 'INTERCEPTOR', 0xaa0000);
        this.ui.createLabel('dir', 'DIR_TO_TARGET', 0xaaaa00);
    }

    initAxesOverlay() {
        this.axesScene = new THREE.Scene();
        this.axesCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
        this.axesCamera.position.z = 1;
        
        const axesHelper = new THREE.AxesHelper(0.5);
        this.axesScene.add(axesHelper);

        this.axesRenderer = new THREE.WebGLRenderer({ alpha: true });
        this.axesRenderer.setSize(300, 300);
        this.axesRenderer.domElement.style.position = 'absolute';
        this.axesRenderer.domElement.style.top = '0px';
        this.axesRenderer.domElement.style.right = '0px';
        document.body.appendChild(this.axesRenderer.domElement);
    }

    animate(time) {
        const deltaTime = Math.min((time - this.lastTime) / 1000, 0.1);
        this.lastTime = time;

        this.aircraft.update(this.input.inputs, deltaTime);
        this.interceptor.update(this.aircraft, this.navigator, deltaTime);

        const dirToTarget = this.aircraft.mesh.position.clone().sub(this.interceptor.mesh.position).normalize();
        this.arrowHelper.position.copy(this.interceptor.mesh.position);
        this.arrowHelper.setDirection(dirToTarget);

        this.ui.updateLabel('aircraft', this.aircraft.mesh.position);
        this.ui.updateLabel('interceptor', this.interceptor.mesh.position);
        this.ui.updateLabel('dir', this.interceptor.mesh.position.clone().add(dirToTarget.multiplyScalar(2.5)), 0);

        this.axesCamera.position.copy(this.camera.position.clone().normalize().multiplyScalar(1.5));
        this.axesCamera.lookAt(new THREE.Vector3(0, 0, 0));

        this.controls.update();
        this.renderer.render(this.scene, this.camera);
        this.axesRenderer.render(this.axesScene, this.axesCamera);
    }
}

const weeeee = new Simulation();