import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { sampleStudentStoryPose } from '../lib/studentStory';

interface StudentStoryCanvasProps {
  scrollProgress: number;
}

const _lookAt = new THREE.Vector3();
const _targetCam = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createStarSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.25, 'rgba(224, 247, 250, 0.9)');
    grad.addColorStop(0.6, 'rgba(45, 212, 191, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPdfPageTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, 512, 640);

    // Top red PDF badge + header bar
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(36, 36, 92, 42);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('PDF', 57, 65);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('EXAM_NOTES_FINAL.pdf', 144, 64);

    // Dense exam text lines & diagram box
    ctx.fillStyle = '#CBD5E1';
    for (let y = 115; y < 320; y += 28) {
      const w = y % 56 === 0 ? 360 : 428;
      ctx.fillRect(36, y, w, 12);
    }

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 345, 440, 115);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(52, 365, 160, 75);
    ctx.fillStyle = '#64748B';
    ctx.fillRect(232, 372, 220, 12);
    ctx.fillRect(232, 398, 190, 12);
    ctx.fillRect(232, 424, 205, 12);

    ctx.fillStyle = '#CBD5E1';
    for (let y = 490; y < 595; y += 28) {
      ctx.fillRect(36, y, y === 574 ? 280 : 420, 12);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createStudySageScreenTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 400;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Deep studio browser background
    ctx.fillStyle = '#09111E';
    ctx.fillRect(0, 0, 640, 400);

    // Browser URL bar
    ctx.fillStyle = '#142033';
    ctx.fillRect(0, 0, 640, 52);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(110, 11, 420, 30);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('studysage.app', 128, 32);

    // Hero brand + Search box inside screen
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('StudySage', 42, 102);

    ctx.fillStyle = '#0F1B2E';
    ctx.fillRect(42, 122, 556, 52);
    ctx.strokeStyle = '#2DD4BF';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 122, 556, 52);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '18px sans-serif';
    ctx.fillText('Search notes: Calvin cycle & ATP yield...', 60, 154);

    // Citation Answer Card preview
    ctx.fillStyle = '#111C2F';
    ctx.fillRect(42, 196, 556, 166);
    ctx.fillStyle = '#2DD4BF';
    ctx.fillRect(42, 196, 130, 26);
    ctx.fillStyle = '#050811';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('GROUNDED [1] [2]', 50, 214);

    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(58, 240, 508, 12);
    ctx.fillRect(58, 264, 480, 12);
    ctx.fillRect(58, 288, 420, 12);

    ctx.fillStyle = '#5EEAD4';
    ctx.fillRect(58, 322, 160, 22);
    ctx.fillRect(232, 322, 160, 22);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function setGroupOpacity(group: THREE.Group, opacity: number) {
  const visible = opacity > 0.02;
  group.visible = visible;
  if (!visible) return;
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m instanceof THREE.Material) {
          m.transparent = opacity < 0.99;
          m.opacity = opacity;
        }
      }
    }
  });
}

export function StudentStoryCanvas({ scrollProgress }: StudentStoryCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  const targetProgressRef = useRef(scrollProgress);
  targetProgressRef.current = scrollProgress;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const scene = new THREE.Scene();
    const bgHex = 0x050811;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.028);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 150);
    camera.position.set(0.8, 1.55, 6.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xa5f3fc, 0x0f172a, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff3db, 2.2);
    keyLight.position.set(4.5, 6.5, 5.5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 20;
      keyLight.shadow.camera.left = -4;
      keyLight.shadow.camera.right = 4;
      keyLight.shadow.camera.top = 4;
      keyLight.shadow.camera.bottom = -4;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 1.45);
    rimLight.position.set(-5, 2.5, -4);
    scene.add(rimLight);

    // Spiral Galaxy Starfield Background
    const starTexture = createStarSpriteTexture();
    const galaxyGroup = new THREE.Group();
    galaxyGroup.position.set(0, 0.4, -7.5);
    galaxyGroup.rotation.x = 0.42;
    scene.add(galaxyGroup);

    const galaxyCount = 2400;
    const gPos = new Float32Array(galaxyCount * 3);
    const gCol = new Float32Array(galaxyCount * 3);
    const cCore = new THREE.Color(0xfde68a);
    const cMid = new THREE.Color(0x2dd4bf);
    const cOut = new THREE.Color(0x6366f1);
    const cTmp = new THREE.Color();

    for (let i = 0; i < galaxyCount; i++) {
      const i3 = i * 3;
      const r = Math.pow(Math.random(), 1.35) * 16;
      const spin = r * 0.58;
      const branch = ((i % 3) / 3) * Math.PI * 2;
      const spread = 0.3 + r * 0.08;
      gPos[i3] = Math.cos(branch + spin) * r + (Math.random() - 0.5) * spread * 1.6;
      gPos[i3 + 1] = (Math.random() - 0.5) * (0.4 + r * 0.03);
      gPos[i3 + 2] = Math.sin(branch + spin) * r + (Math.random() - 0.5) * spread * 1.6;

      const t = r / 16;
      if (t < 0.35) cTmp.copy(cCore).lerp(cMid, t / 0.35);
      else cTmp.copy(cMid).lerp(cOut, (t - 0.35) / 0.65);
      gCol[i3] = cTmp.r;
      gCol[i3 + 1] = cTmp.g;
      gCol[i3 + 2] = cTmp.b;
    }

    const galaxyGeo = new THREE.BufferGeometry();
    galaxyGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
    galaxyGeo.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
    const galaxyMat = new THREE.PointsMaterial({
      size: 0.16,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      map: starTexture,
      transparent: true,
      opacity: 0.88,
    });
    const galaxyPoints = new THREE.Points(galaxyGeo, galaxyMat);
    galaxyGroup.add(galaxyPoints);

    // Stage Root (shifted right on desktop so left narrative column stays uncluttered)
    const stageRoot = new THREE.Group();
    scene.add(stageRoot);

    // Grounded Cosmic Pedestal Disc at y = -1.15
    const floorY = -1.15;
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.55,
      metalness: 0.45,
    });
    const pedestalRimMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x0f5c52,
      emissiveIntensity: 0.45,
      metalness: 0.85,
      roughness: 0.2,
    });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.88, 0.12, 48), pedestalMat);
    pedestal.position.y = floorY - 0.06;
    pedestal.receiveShadow = !isSoftwareGl;
    const pedestalRim = new THREE.Mesh(new THREE.TorusGeometry(1.76, 0.02, 12, 64), pedestalRimMat);
    pedestalRim.rotation.x = Math.PI / 2;
    pedestalRim.position.y = floorY;
    stageRoot.add(pedestal, pedestalRim);

    // =========================================================================
    // Articulated 3D Student Character (hierarchical joints, PBR materials)
    // =========================================================================
    const studentRoot = new THREE.Group();
    stageRoot.add(studentRoot);

    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xf1bfa0,
      roughness: 0.62,
      metalness: 0.04,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x1e1b2e,
      roughness: 0.78,
      metalness: 0.08,
    });
    const hoodieMat = new THREE.MeshStandardMaterial({
      color: 0x0f766e,
      roughness: 0.72,
      metalness: 0.08,
    });
    const accentStripeMat = new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      roughness: 0.45,
      metalness: 0.2,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.8,
      metalness: 0.06,
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.55,
      metalness: 0.1,
    });
    const glassesMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.88,
      roughness: 0.18,
    });
    const darkDetailMat = new THREE.MeshStandardMaterial({
      color: 0x090d16,
      roughness: 0.35,
      metalness: 0.15,
    });

    // Hip root (standing leg bottom rests flush at floorY = -1.15 -> hip center at -0.18)
    const hipGroup = new THREE.Group();
    hipGroup.position.set(0, -0.18, 0);
    studentRoot.add(hipGroup);

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.2, 0.28), pantsMat);
    pelvis.castShadow = !isSoftwareGl;
    hipGroup.add(pelvis);

    // Torso Pivot
    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.08, 0);
    hipGroup.add(torsoPivot);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.66, 18), hoodieMat);
    chest.position.y = 0.34;
    chest.scale.set(1.12, 1, 0.72);
    chest.castShadow = !isSoftwareGl;
    torsoPivot.add(chest);

    const hoodieCollar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.055, 10, 24), hoodieMat);
    hoodieCollar.rotation.x = Math.PI / 2;
    hoodieCollar.position.set(0, 0.66, -0.02);
    torsoPivot.add(hoodieCollar);

    const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.04), accentStripeMat);
    chestStripe.position.set(0.11, 0.48, 0.17);
    torsoPivot.add(chestStripe);

    // Head Pivot
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.72, 0);
    torsoPivot.add(headPivot);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.14, 14), skinMat);
    neck.position.y = 0.04;
    headPivot.add(neck);

    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 24), skinMat);
    headSphere.position.y = 0.26;
    headSphere.scale.set(0.96, 1.04, 0.96);
    headSphere.castShadow = !isSoftwareGl;
    headPivot.add(headSphere);

    // Hair Cap & Side/Front Sculpt
    const hairBack = new THREE.Mesh(
      new THREE.SphereGeometry(0.265, 20, 20, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat,
    );
    hairBack.position.set(0, 0.28, -0.02);
    hairBack.rotation.x = -0.25;
    const hairTuft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.22), hairMat);
    hairTuft.position.set(0.02, 0.47, 0.09);
    hairTuft.rotation.set(0.22, 0, -0.1);
    headPivot.add(hairBack, hairTuft);

    // Glasses frames + Eyes + Expressive Brows & Mouth
    const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
    const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 12), eyeWhiteMat);
    leftEye.position.set(-0.088, 0.28, 0.215);
    const rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 12), eyeWhiteMat);
    rightEye.position.set(0.088, 0.28, 0.215);

    const leftPupil = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 10), darkDetailMat);
    leftPupil.position.set(-0.088, 0.28, 0.242);
    const rightPupil = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 10), darkDetailMat);
    rightPupil.position.set(0.088, 0.28, 0.242);

    const glassFrameL = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.009, 8, 24), glassesMat);
    glassFrameL.position.set(-0.088, 0.28, 0.238);
    const glassFrameR = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.009, 8, 24), glassesMat);
    glassFrameR.position.set(0.088, 0.28, 0.238);
    const glassBridge = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.01, 0.01), glassesMat);
    glassBridge.position.set(0, 0.285, 0.245);

    const browLeft = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.022), hairMat);
    browLeft.position.set(-0.088, 0.365, 0.225);
    const browRight = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.022), hairMat);
    browRight.position.set(0.088, 0.365, 0.225);

    // Three-segment mouth so it cleanly curves into confusion wobble or a wide smile
    const mouthLeft = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.016, 0.018), darkDetailMat);
    mouthLeft.position.set(-0.036, 0.165, 0.232);
    const mouthCenter = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.016, 0.018), darkDetailMat);
    mouthCenter.position.set(0, 0.165, 0.236);
    const mouthRight = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.016, 0.018), darkDetailMat);
    mouthRight.position.set(0.036, 0.165, 0.232);

    headPivot.add(
      leftEye,
      rightEye,
      leftPupil,
      rightPupil,
      glassFrameL,
      glassFrameR,
      glassBridge,
      browLeft,
      browRight,
      mouthLeft,
      mouthCenter,
      mouthRight,
    );

    // Helper to build articulated Arm
    function createArm(side: -1 | 1) {
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(side * 0.31, 0.58, 0);

      const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.06, 0.32, 14), hoodieMat);
      upperArm.position.y = -0.15;
      upperArm.castShadow = !isSoftwareGl;
      shoulderPivot.add(upperArm);

      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.31, 0);
      shoulderPivot.add(elbowPivot);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, 0.28, 14), hoodieMat);
      forearm.position.y = -0.13;
      elbowPivot.add(forearm);

      const wristPivot = new THREE.Group();
      wristPivot.position.set(0, -0.29, 0);
      elbowPivot.add(wristPivot);

      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 14), skinMat);
      wristPivot.add(palm);

      let thumbPivot: THREE.Group | null = null;
      if (side === 1) {
        thumbPivot = new THREE.Group();
        thumbPivot.position.set(0, 0.02, 0.04);
        const thumbMesh = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.022, 0.065, 6, 10),
          skinMat,
        );
        thumbMesh.position.y = 0.045;
        thumbPivot.add(thumbMesh);
        wristPivot.add(thumbPivot);
      }

      return { shoulderPivot, elbowPivot, wristPivot, thumbPivot };
    }

    const leftArm = createArm(-1);
    const rightArm = createArm(1);
    torsoPivot.add(leftArm.shoulderPivot, rightArm.shoulderPivot);

    // Helper to build articulated Leg
    function createLeg(side: -1 | 1) {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(side * 0.13, -0.04, 0);

      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.075, 0.44, 14), pantsMat);
      thigh.position.y = -0.22;
      thigh.castShadow = !isSoftwareGl;
      hipPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.44, 0);
      hipPivot.add(kneePivot);

      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.06, 0.42, 14), pantsMat);
      shin.position.y = -0.21;
      shin.castShadow = !isSoftwareGl;
      kneePivot.add(shin);

      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.24), shoeMat);
      shoe.position.set(0, -0.44, 0.045);
      shoe.castShadow = !isSoftwareGl;
      kneePivot.add(shoe);

      return { hipPivot, kneePivot };
    }

    const leftLeg = createLeg(-1);
    const rightLeg = createLeg(1);
    hipGroup.add(leftLeg.hipPivot, rightLeg.hipPivot);

    // =========================================================================
    // Scene Props: 3D Question Mark, Study Chair, PDF & Notes Stack, Desk & Laptop, Happy Badge
    // =========================================================================

    // 1. 3D Question Mark (?) above head
    const questionGroup = new THREE.Group();
    const qCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.11, 0.22, 0),
      new THREE.Vector3(-0.11, 0.36, 0),
      new THREE.Vector3(0.02, 0.43, 0),
      new THREE.Vector3(0.13, 0.35, 0),
      new THREE.Vector3(0.12, 0.22, 0),
      new THREE.Vector3(0.01, 0.14, 0),
      new THREE.Vector3(0.0, 0.05, 0),
    ]);
    const qMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.72,
      metalness: 0.55,
      roughness: 0.22,
    });
    const qHook = new THREE.Mesh(new THREE.TubeGeometry(qCurve, 32, 0.048, 12, false), qMat);
    const qDot = new THREE.Mesh(new THREE.SphereGeometry(0.054, 14, 14), qMat);
    qDot.position.set(0, -0.08, 0);
    questionGroup.add(qHook, qDot);
    stageRoot.add(questionGroup);

    // 2. 3D Study Chair
    const chairGroup = new THREE.Group();
    const chairFabricMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.72,
      metalness: 0.15,
    });
    const chairMetalMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.88,
      roughness: 0.22,
    });
    const seatPan = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.09, 0.58), chairFabricMat);
    seatPan.position.set(0, floorY + 0.47, 0);
    const backSupport = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.06), chairMetalMat);
    backSupport.position.set(0, floorY + 0.7, -0.28);
    const backRest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.44, 0.08), chairFabricMat);
    backRest.position.set(0, floorY + 0.94, -0.26);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.42, 12), chairMetalMat);
    post.position.set(0, floorY + 0.24, 0);
    const chairBase = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.05, 6), chairMetalMat);
    chairBase.position.set(0, floorY + 0.03, 0);
    chairGroup.add(seatPan, backSupport, backRest, post, chairBase);
    stageRoot.add(chairGroup);

    // 3. 3D PDF & Notes Stack
    const notesGroup = new THREE.Group();
    const pdfTex = createPdfPageTexture(maxAnisotropy);
    const pdfPageMat = new THREE.MeshStandardMaterial({
      map: pdfTex,
      roughness: 0.78,
      metalness: 0.02,
    });
    const notebookMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      roughness: 0.65,
      metalness: 0.12,
    });
    const page1 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.58), pdfPageMat);
    page1.position.y = 0.04;
    const page2 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.58), pdfPageMat);
    page2.position.set(0.03, 0.02, -0.02);
    page2.rotation.y = 0.14;
    const notebook = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.035, 0.6), notebookMat);
    notebook.position.set(-0.02, 0, 0.02);
    notebook.rotation.y = -0.1;
    notesGroup.add(notebook, page2, page1);
    stageRoot.add(notesGroup);

    // 4. 3D Study Desk + Glowing StudySage Laptop
    const deskGroup = new THREE.Group();
    const deskTopMat = new THREE.MeshStandardMaterial({
      color: 0x172033,
      roughness: 0.45,
      metalness: 0.25,
    });
    const deskTrimMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.75,
      roughness: 0.28,
    });
    const deskSurfaceY = floorY + 0.74;
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.07, 0.86), deskTopMat);
    deskTop.position.set(0, deskSurfaceY, 0);
    deskTop.receiveShadow = !isSoftwareGl;
    const legGeo = new THREE.CylinderGeometry(0.032, 0.026, 0.74, 12);
    const legOffsets = [
      [-0.76, -0.34],
      [0.76, -0.34],
      [-0.76, 0.34],
      [0.76, 0.34],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(legGeo, deskTrimMat);
      leg.position.set(lx, floorY + 0.37, lz);
      deskGroup.add(leg);
    }
    deskGroup.add(deskTop);

    // Laptop on Desk facing the student (tilted slightly so camera sees the glowing StudySage search screen!)
    const laptopGroup = new THREE.Group();
    laptopGroup.position.set(-0.14, deskSurfaceY + 0.045, 0.04);
    laptopGroup.rotation.y = -0.34;
    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.88,
      roughness: 0.22,
    });
    const keyboardMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.65,
      metalness: 0.15,
    });
    const screenTex = createStudySageScreenTexture(maxAnisotropy);
    const screenMat = new THREE.MeshStandardMaterial({
      map: screenTex,
      emissive: 0xffffff,
      emissiveMap: screenTex,
      emissiveIntensity: 0.78,
      roughness: 0.2,
    });

    const laptopBase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.024, 0.52), chassisMat);
    const keyboardDeck = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.006, 0.28), keyboardMat);
    keyboardDeck.position.set(0, 0.014, -0.05);
    laptopGroup.add(laptopBase, keyboardDeck);

    const laptopLidPivot = new THREE.Group();
    laptopLidPivot.position.set(0, 0.012, 0.25);
    const lidBack = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.48, 0.02), chassisMat);
    lidBack.position.set(0, 0.24, 0);
    const lidScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.71, 0.43), screenMat);
    lidScreen.position.set(0, 0.24, -0.012);
    lidScreen.rotation.y = Math.PI;
    laptopLidPivot.add(lidBack, lidScreen);
    laptopGroup.add(laptopLidPivot);
    deskGroup.add(laptopGroup);
    stageRoot.add(deskGroup);

    // 5. Celebration Teal Check Orbiter in Stage 4
    const celebrationGroup = new THREE.Group();
    celebrationGroup.position.set(0.88, 0.75, 0.2);
    const badgeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.026, 12, 36),
      new THREE.MeshStandardMaterial({
        color: 0x2dd4bf,
        emissive: 0x0f766e,
        emissiveIntensity: 0.65,
        metalness: 0.85,
        roughness: 0.2,
      }),
    );
    const checkStemA = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.14, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x5eead4,
        emissive: 0x2dd4bf,
        emissiveIntensity: 0.7,
        roughness: 0.2,
      }),
    );
    checkStemA.position.set(-0.05, -0.02, 0);
    checkStemA.rotation.z = 0.68;
    const checkStemB = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.24, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x5eead4,
        emissive: 0x2dd4bf,
        emissiveIntensity: 0.7,
        roughness: 0.2,
      }),
    );
    checkStemB.position.set(0.05, 0.02, 0);
    checkStemB.rotation.z = -0.58;
    celebrationGroup.add(badgeRing, checkStemA, checkStemB);
    stageRoot.add(celebrationGroup);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const cursorTarget = { x: 0, y: 0 };
    const cursorSmoothed = { x: 0, y: 0 };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      cursorTarget.x = THREE.MathUtils.clamp(nx, -1, 1);
      cursorTarget.y = THREE.MathUtils.clamp(ny, -1, 1);
    };

    const handlePointerLeave = () => {
      cursorTarget.x = 0;
      cursorTarget.y = 0;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);
    document.addEventListener('mouseleave', handlePointerLeave);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const timer = new THREE.Timer();
    timer.connect(document);
    let frameId = 0;
    let disposed = false;
    let smoothedProgress = targetProgressRef.current;

    function afterDraw(cb: (timestamp?: number) => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext | null;
      if (disposed || !gl || gl.isContextLost() || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(() => cb(), 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || gl.isContextLost()) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(() => cb(), 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick(timestamp?: number) {
      if (disposed) return;
      timer.update(timestamp);
      const delta = Math.min(timer.getDelta(), 0.08);
      const elapsed = timer.getElapsed();
      const idleFactor = prefersReducedMotion ? 0 : 1;

      smoothedProgress = THREE.MathUtils.damp(
        smoothedProgress,
        targetProgressRef.current,
        prefersReducedMotion ? 18 : 7.5,
        delta,
      );
      cursorSmoothed.x = THREE.MathUtils.damp(cursorSmoothed.x, cursorTarget.x, 4.5, delta);
      cursorSmoothed.y = THREE.MathUtils.damp(cursorSmoothed.y, cursorTarget.y, 4.5, delta);

      const pose = sampleStudentStoryPose(smoothedProgress);

      // Keep student stage anchored nicely on the right half on desktop, centered slightly higher on mobile so he sits cleanly above & behind the frosted glass card
      const isNarrow = camera.aspect < 1.05;
      const stageAnchorX = isNarrow ? 0 : 1.32;
      const stageAnchorY = isNarrow ? 0.24 : 0;
      stageRoot.position.set(stageAnchorX, stageAnchorY, 0);

      // Camera softly frames the 4 stages + cursor parallax
      const camZoomZ = isNarrow ? 6.65 + pose.deskOpacity * 0.45 : 5.75 + pose.deskOpacity * 0.45;
      _targetCam.set(
        cursorSmoothed.x * 0.55 + (pose.torsoYaw * -0.45),
        0.55 + cursorSmoothed.y * 0.35 + (pose.hipY * 0.25),
        camZoomZ,
      );
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCam.x, 4.0, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCam.y, 4.0, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCam.z, 4.0, delta);
      _lookAt.set(
        stageAnchorX * 0.42 + cursorSmoothed.x * 0.14,
        isNarrow ? 0.04 : -0.12,
        0.1,
      );
      camera.lookAt(_lookAt);

      // Galaxy reacts gently to cursor & slowly drifts
      galaxyPoints.rotation.y = elapsed * 0.03 * idleFactor + smoothedProgress * 0.4;
      galaxyGroup.rotation.x = 0.42 - cursorSmoothed.y * 0.12;
      galaxyGroup.rotation.z = -cursorSmoothed.x * 0.1;

      // Apply Character Pose
      const breath = Math.sin(elapsed * 2.1) * 0.012 * idleFactor;
      hipGroup.position.set(0, -0.18 + pose.hipY, pose.hipZ);

      torsoPivot.rotation.set(pose.torsoPitch + breath, pose.torsoYaw, 0);

      // Head looks toward camera/cursor while preserving confused tilt
      headPivot.rotation.set(
        pose.headPitch - cursorSmoothed.y * 0.14,
        pose.headYaw + cursorSmoothed.x * 0.26,
        pose.headRoll,
      );

      // Expressive Brows & Mouth
      browLeft.rotation.z = -pose.browFurrow * 0.28;
      browRight.rotation.z = pose.browFurrow * 0.28;
      const browLift = pose.browFurrow < 0 ? Math.abs(pose.browFurrow) * 0.024 : 0;
      browLeft.position.y = 0.365 + browLift;
      browRight.position.y = 0.365 + browLift;

      const smile = pose.smileAmount;
      mouthLeft.position.y = 0.165 + smile * 0.018;
      mouthRight.position.y = 0.165 + smile * 0.018;
      mouthCenter.position.y = 0.165 - Math.max(0, smile) * 0.008;
      mouthLeft.rotation.z = -smile * 0.38;
      mouthRight.rotation.z = smile * 0.38;
      mouthCenter.rotation.z = smile < 0 ? smile * 0.28 : 0;

      // Arms & Thumbs-Up
      const typingBob =
        pose.stageIndex === 2 ? Math.sin(elapsed * 9.5) * 0.05 * idleFactor : 0;
      leftArm.shoulderPivot.rotation.set(pose.leftShoulderX, 0, pose.leftShoulderZ);
      leftArm.elbowPivot.rotation.x = pose.leftElbowX + typingBob;

      rightArm.shoulderPivot.rotation.set(pose.rightShoulderX, 0, pose.rightShoulderZ);
      rightArm.elbowPivot.rotation.x = pose.rightElbowX - typingBob;
      rightArm.wristPivot.rotation.z = pose.rightWristZ;
      if (rightArm.thumbPivot) {
        rightArm.thumbPivot.scale.setScalar(0.75 + pose.thumbUpFactor * 0.6);
        rightArm.thumbPivot.rotation.x = (1 - pose.thumbUpFactor) * 1.1;
      }

      // Legs
      leftLeg.hipPivot.rotation.x = pose.leftHipX;
      leftLeg.kneePivot.rotation.x = pose.leftKneeX;
      rightLeg.hipPivot.rotation.x = pose.rightHipX;
      rightLeg.kneePivot.rotation.x = pose.rightKneeX;

      // Question Mark (?)
      questionGroup.position.set(
        pose.headRoll * -0.4 + 0.16,
        0.98 + pose.hipY * 0.55 + Math.sin(elapsed * 2.8) * 0.06 * idleFactor,
        0.15,
      );
      questionGroup.rotation.y = Math.sin(elapsed * 1.6) * 0.22 * idleFactor + cursorSmoothed.x * 0.25;
      questionGroup.scale.setScalar(Math.max(0.01, pose.questionScale));
      setGroupOpacity(questionGroup, pose.questionOpacity);

      // Chair
      chairGroup.position.set(pose.chairX, 0, pose.chairZ);
      setGroupOpacity(chairGroup, pose.chairOpacity);

      // PDF & Notes Stack (smoothly transitions from student's hands -> desk corner)
      const inHandsX = -0.04;
      const inHandsY = -0.02;
      const inHandsZ = 0.44;
      const onDeskX = 0.52;
      const onDeskY = deskSurfaceY + 0.055;
      const onDeskZ = pose.deskZ - 0.1;

      notesGroup.position.set(
        THREE.MathUtils.lerp(onDeskX, inHandsX, pose.notesInHands),
        THREE.MathUtils.lerp(onDeskY, inHandsY, pose.notesInHands),
        THREE.MathUtils.lerp(onDeskZ, inHandsZ, pose.notesInHands),
      );
      notesGroup.rotation.set(
        THREE.MathUtils.lerp(0, 0.52, pose.notesInHands),
        THREE.MathUtils.lerp(-0.22, 0.14, pose.notesInHands),
        0,
      );
      setGroupOpacity(notesGroup, pose.notesOpacity);

      // Desk & Laptop
      deskGroup.position.set(0, 0, pose.deskZ);
      laptopLidPivot.rotation.x = (1 - pose.laptopOpenAngle) * (Math.PI * 0.48) - 0.18;
      setGroupOpacity(deskGroup, pose.deskOpacity);

      // Celebration Checkmark
      celebrationGroup.position.set(
        0.82,
        0.55 + Math.sin(elapsed * 2.5) * 0.06 * idleFactor,
        0.22,
      );
      celebrationGroup.rotation.y = cursorSmoothed.x * 0.3 + Math.sin(elapsed * 1.4) * 0.15;
      celebrationGroup.scale.setScalar(Math.max(0.01, pose.celebrationFactor));
      setGroupOpacity(celebrationGroup, pose.celebrationFactor);

      renderer.render(scene, camera);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      document.removeEventListener('mouseleave', handlePointerLeave);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      pdfTex.dispose();
      screenTex.dispose();
      starTexture.dispose();
      envTex.dispose();
      timer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#050811]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 60% 55% at 68% 45%, rgba(45, 212, 191, 0.16), transparent 65%), radial-gradient(ellipse 50% 45% at 28% 70%, rgba(99, 102, 241, 0.14), transparent 70%), linear-gradient(180deg, #050811 0%, #091021 100%)',
        }}
      />
      <div ref={mountRef} className="absolute inset-0" />
      {webglLost && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-slate-300">
          3D student scene paused while graphics context recovers.
        </div>
      )}
    </div>
  );
}
