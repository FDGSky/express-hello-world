import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw, Users } from 'lucide-react';
import type { ApprovalTicket, OfficeEvent, Organization, SystemStatus } from '../../shared/types.js';
import { playOfficeSfx } from '../sfx.js';

interface Office3DCanvasProps {
  activeOrg: Organization;
  eventQueue: OfficeEvent[];
  tickets: ApprovalTicket[];
  activeModels?: SystemStatus['activeModels'];
  soundEnabled: boolean;
  pendingBossCount: number;
  totalProcessed: number;
  totalBlocked: number;
  onOpenCustomerRegistry: () => void;
}

interface InspectedEntity {
  key: string;
  title: string;
  role: string;
  model: string;
  desc: string;
  hasCrmLink?: boolean;
}

interface Agent3D {
  key: string;
  label: string;
  group: THREE.Group;
  head: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  folderMesh: THREE.Mesh;
  homePos: THREE.Vector3;
  baseRotY: number;
  waypoints: THREE.Vector3[];
  workingTimer: number;
  sleeping: boolean;
  bubble: string;
  bubbleColor: string;
  bubbleTimer: number;
  bobOffset: number;
}

interface ProjectedTag {
  key: string;
  label: string;
  x: number;
  y: number;
  sleeping: boolean;
  bubble: string;
  bubbleColor: string;
  visible: boolean;
}

const AMBIENT_QUIPS: Record<string, string[]> = {
  dwight: [
    'Bears. Beets. VirusTotal.',
    'Eyes on the SMS door.',
    'Identity theft is NOT a joke!',
    'My stapler is safe in Jell-O.',
  ],
  pam: [
    'Click me for Customer CRM!',
    'Neon DB & EST Calendar synced.',
    'English & Español ready!',
    'Reception desk is spotless.',
  ],
  claude: ['Brand voice: sharp.', 'Zero unapproved promises.', 'Claude Sonnet online.'],
  gemini: ['Checking chat history...', 'EST slots verified.', 'Multilingual context: ON.'],
  gpt: ['Keeping SMS warm & crisp.', 'Tone check: 10/10.', 'Ready to review drafts!'],
  deepseek: ['No cross-business leaks!', 'Discount caps locked.', 'Policy shield active.'],
  manager: ['Zzz... wake me for VIPs.', 'Zzz... saving GPT-5 tokens...', 'Zzz... $500K+ only...'],
  michael: ['World’s Best Boss.', 'Coffee is hot. Ready!', 'Hit Approve or No Reply!'],
  bandit: ['Purrr... 🐱', 'Meow! ♥', '*knocks pen off desk*'],
};

export const Office3DCanvas: React.FC<Office3DCanvasProps> = ({
  activeOrg,
  eventQueue,
  tickets,
  activeModels,
  soundEnabled,
  pendingBossCount,
  totalProcessed,
  totalBlocked,
  onOpenCustomerRegistry,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [currentEvent, setCurrentEvent] = useState<OfficeEvent | null>(null);
  const [inspected, setInspected] = useState<InspectedEntity | null>(null);
  const [tags, setTags] = useState<ProjectedTag[]>([]);
  const [webglError, setWebglError] = useState(false);

  const lastEventIdRef = useRef<string | null>(null);
  const playbackQueueRef = useRef<OfficeEvent[]>([]);
  const isPlayingRef = useRef(false);
  const activeOrgRef = useRef(activeOrg);
  const soundEnabledRef = useRef(soundEnabled);
  const pendingBossRef = useRef(pendingBossCount);

  const agentsRef = useRef<Record<string, Agent3D>>({});
  const catRef = useRef<{
    group: THREE.Group | null;
    tail: THREE.Mesh | null;
    target: THREE.Vector3;
    pauseTimer: number;
    bubble: string;
    bubbleTimer: number;
  }>({
    group: null,
    tail: null,
    target: new THREE.Vector3(-3.5, 0, -0.5),
    pauseTimer: 80,
    bubble: '',
    bubbleTimer: 0,
  });
  const truckRef = useRef<{
    group: THREE.Group | null;
    papers: THREE.Mesh | null;
    state: 'parked' | 'loading' | 'driving_out' | 'returning';
    timer: number;
  }>({
    group: null,
    papers: null,
    state: 'parked',
    timer: 0,
  });
  const beaconRef = useRef<{ light: THREE.PointLight | null; mesh: THREE.Mesh | null; timer: number; color: number }>({
    light: null,
    mesh: null,
    timer: 0,
    color: 0x22c55e,
  });
  const tableFolderRef = useRef<THREE.Mesh | null>(null);
  const cameraStateRef = useRef({
    azimuth: 0.62,
    polar: 0.92,
    distance: 26,
    targetAzimuth: 0.62,
    targetPolar: 0.92,
    targetDistance: 26,
    dragging: false,
    lastX: 0,
    lastY: 0,
    dragMoved: 0,
  });

  useEffect(() => {
    activeOrgRef.current = activeOrg;
  }, [activeOrg]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    pendingBossRef.current = pendingBossCount;
  }, [pendingBossCount]);

  // Queue incoming SSE / synthetic events sequentially so every step is visible in 3D
  useEffect(() => {
    if (eventQueue.length === 0) return;
    const latest = eventQueue[eventQueue.length - 1];
    if (latest.id === lastEventIdRef.current) return;

    const lastIdx = lastEventIdRef.current
      ? eventQueue.findIndex((e) => e.id === lastEventIdRef.current)
      : -1;
    const newlyAdded = lastIdx >= 0 ? eventQueue.slice(lastIdx + 1) : [latest];
    lastEventIdRef.current = latest.id;
    playbackQueueRef.current.push(...newlyAdded);

    const pump = () => {
      if (isPlayingRef.current) return;
      const next = playbackQueueRef.current.shift();
      if (!next) return;
      isPlayingRef.current = true;
      setCurrentEvent(next);
      setTimeout(() => {
        isPlayingRef.current = false;
        pump();
      }, 1350);
    };
    pump();
  }, [eventQueue]);

  // Choreography triggers in 3D world
  useEffect(() => {
    if (!currentEvent) return;
    const ag = agentsRef.current;
    if (!ag.dwight) return;

    const folderHex = currentEvent.orgSlug === 'cleaning' ? 0x38bdf8 : 0xa78bfa;
    const sfx = (name: Parameters<typeof playOfficeSfx>[0]) => {
      if (soundEnabledRef.current) playOfficeSfx(name);
    };

    const setBubble = (key: string, text: string, color: string, duration = 170) => {
      if (!ag[key]) return;
      ag[key].bubble = text;
      ag[key].bubbleColor = color;
      ag[key].bubbleTimer = duration;
    };

    const walk = (key: string, pts: Array<[number, number]>, carryHex: number | null) => {
      const a = ag[key];
      if (!a) return;
      a.waypoints = pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
      if (carryHex !== null) {
        (a.folderMesh.material as THREE.MeshStandardMaterial).color.setHex(carryHex);
        a.folderMesh.visible = true;
      } else {
        a.folderMesh.visible = false;
      }
    };

    const triggerTruck = (hex: number) => {
      truckRef.current.state = 'loading';
      truckRef.current.timer = 45;
      if (truckRef.current.papers) {
        (truckRef.current.papers.material as THREE.MeshStandardMaterial).color.setHex(hex);
        truckRef.current.papers.visible = true;
      }
    };

    switch (currentEvent.stage) {
      case 'incoming_sms':
        sfx('sms');
        beaconRef.current.color = 0x38bdf8;
        beaconRef.current.timer = 120;
        walk('dwight', [[-10.4, -3.9], [ag.dwight.homePos.x, ag.dwight.homePos.z]], folderHex);
        setBubble('dwight', 'HALT! GRABBING SMS!', '#facc15', 160);
        break;

      case 'security_scanning':
        sfx('scan');
        beaconRef.current.color = 0x38bdf8;
        beaconRef.current.timer = 140;
        ag.dwight.workingTimer = 110;
        setBubble('dwight', 'FALSE! SCANNING HASH...', '#38bdf8', 160);
        break;

      case 'security_blocked':
        sfx('alarm');
        beaconRef.current.color = 0xef4444;
        beaconRef.current.timer = 210;
        setBubble('dwight', 'THREAT NEUTRALIZED! 🚨', '#ef4444', 210);
        catRef.current.bubble = 'HISS! 😾';
        catRef.current.bubbleTimer = 130;
        break;

      case 'security_passed':
        beaconRef.current.color = 0x22c55e;
        beaconRef.current.timer = 90;
        setBubble('dwight', 'CLEAR! HANDING TO PAM', '#4ade80', 140);
        walk('dwight', [[-5.6, -2.5], [-5.8, 2.4], [ag.dwight.homePos.x, ag.dwight.homePos.z]], folderHex);
        break;

      case 'manager_waking':
        sfx('boss_bell');
        beaconRef.current.color = 0xfbbf24;
        beaconRef.current.timer = 180;
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 150;
        setBubble('dwight', 'CODE GOLD! WAKE MGR!', '#fbbf24', 150);
        setBubble('manager', 'AWAKE! VIP ALERT! ⚡', '#fbbf24', 180);
        break;

      case 'agent_drafting':
        ag.pam.workingTimer = 120;
        ag.brand_ver.workingTimer = 110;
        ag.msg_ver.workingTimer = 110;
        walk('pam', [[-4.8, 2.5], [-2.5, -2.2], [ag.pam.homePos.x, ag.pam.homePos.z]], folderHex);
        setBubble('pam', 'DB + CAL → DRAFTING!', '#38bdf8', 150);
        setBubble('brand_ver', 'BRAND CHECK ✓', '#38bdf8', 150);
        setBubble('msg_ver', 'LANG + CONTEXT ✓', '#f59e0b', 150);
        break;

      case 'jury_deliberating':
        sfx('jury');
        if (tableFolderRef.current) {
          (tableFolderRef.current.material as THREE.MeshStandardMaterial).color.setHex(folderHex);
          tableFolderRef.current.visible = true;
        }
        walk('brand_ver', [[-4.4, -2.0], [-4.4, 2.6], [-2.8, 2.6], [ag.brand_ver.homePos.x, ag.brand_ver.homePos.z]], folderHex);
        ag.claude.workingTimer = 160;
        ag.gemini.workingTimer = 160;
        ag.gpt.workingTimer = 160;
        ag.deepseek.workingTimer = 160;
        setBubble('claude', '1. BRAND VOICE?', '#f59e0b', 130);
        setTimeout(() => setBubble('gemini', '2. CONTEXT & CAL?', '#38bdf8', 130), 260);
        setTimeout(() => setBubble('gpt', '3. SALES TONE?', '#10b981', 130), 520);
        setTimeout(() => setBubble('deepseek', '4. POLICY RISK?', '#a855f7', 130), 780);
        break;

      case 'manager_overseeing':
        sfx('jury');
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 170;
        walk('manager', [[3.3, 2.6], [3.3, 1.4], [ag.manager.homePos.x, ag.manager.homePos.z]], 0xfbbf24);
        setBubble('manager', 'GPT-5: AUDITING ALL 4!', '#fbbf24', 190);
        break;

      case 'jury_rewrite':
        sfx('scan');
        setBubble('michael', 'MAKE IT PUNCHIER!', '#f43f5e', 150);
        setBubble('pam', 'POLISHING DRAFT!', '#f472b6', 150);
        break;

      case 'boss_pending':
        sfx('boss_bell');
        if (tableFolderRef.current) tableFolderRef.current.visible = false;
        walk('claude', [[-4.4, 2.6], [-4.4, -0.6], [5.4, -2.2], [-4.4, -0.6], [ag.claude.homePos.x, ag.claude.homePos.z]], folderHex);
        ag.michael.workingTimer = 130;
        setBubble('michael', 'WORLD’S BEST BOSS ON IT!', '#fbbf24', 210);
        setTimeout(() => {
          if (ag.manager) ag.manager.sleeping = true;
        }, 2800);
        if (currentEvent.jurorVotes) {
          for (const v of currentEvent.jurorVotes) {
            setBubble(v.jurorId, `${v.overallScore}% ${v.vote === 'approve' ? '✓' : '⚠'}`, v.vote === 'approve' ? '#4ade80' : '#fbbf24', 175);
          }
        }
        break;

      case 'auto_sent':
        sfx('approve_truck');
        if (tableFolderRef.current) tableFolderRef.current.visible = false;
        setTimeout(() => {
          if (ag.manager) ag.manager.sleeping = true;
        }, 2400);
        if (currentEvent.jurorVotes) {
          for (const v of currentEvent.jurorVotes) {
            setBubble(v.jurorId, `${v.overallScore}% ✓`, '#4ade80', 160);
          }
        }
        walk('claude', [[4.2, 4.2], [6.4, 4.2], [ag.claude.homePos.x, ag.claude.homePos.z]], folderHex);
        triggerTruck(folderHex);
        catRef.current.bubble = 'PURR ♥';
        catRef.current.bubbleTimer = 130;
        break;

      case 'boss_approved':
        sfx('approve_truck');
        walk('michael', [[5.4, -1.8], [5.4, 3.8], [6.5, 4.2], [5.4, -1.8], [ag.michael.homePos.x, ag.michael.homePos.z]], 0x22c55e);
        setBubble('michael', 'APPROVED! SHIP IT! 🚚', '#4ade80', 180);
        triggerTruck(folderHex);
        catRef.current.bubble = 'MEOW! ♥';
        catRef.current.bubbleTimer = 130;
        break;

      case 'boss_rejected':
        sfx('reject');
        setBubble('michael', 'NO! GOD! PLEASE NO! ✕', '#ef4444', 190);
        break;

      case 'boss_no_reply':
        sfx('click');
        setBubble('michael', 'IGNORED! ZERO REPLY 🔇', '#94a3b8', 190);
        break;

      default:
        break;
    }
  }, [currentEvent]);

  // Main Three.js 3D Scene Setup
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b101d);
    scene.fog = new THREE.FogExp2(0x0b101d, 0.012);

    const camera = new THREE.PerspectiveCamera(36, 16 / 10, 0.5, 120);
    const lookTarget = new THREE.Vector3(0, 0.6, 0.2);

    const updateCamera = () => {
      const c = cameraStateRef.current;
      c.azimuth += (c.targetAzimuth - c.azimuth) * 0.12;
      c.polar += (c.targetPolar - c.polar) * 0.12;
      c.distance += (c.targetDistance - c.distance) * 0.12;
      camera.position.set(
        lookTarget.x + c.distance * Math.sin(c.polar) * Math.sin(c.azimuth),
        lookTarget.y + c.distance * Math.cos(c.polar),
        lookTarget.z + c.distance * Math.sin(c.polar) * Math.cos(c.azimuth)
      );
      camera.lookAt(lookTarget);
    };
    updateCamera();

    // Lighting — warm sunlit miniature studio
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.95);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.35);
    sun.position.set(14, 22, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 55;
    sun.shadow.camera.left = -16;
    sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 14;
    sun.shadow.camera.bottom = -14;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-14, 10, -10);
    scene.add(rimLight);

    // Helper builders
    const addBox = (
      parent: THREE.Object3D,
      w: number,
      h: number,
      d: number,
      color: number,
      x: number,
      y: number,
      z: number,
      opts?: { roughness?: number; metalness?: number; opacity?: number; emissive?: number; castShadow?: boolean }
    ) => {
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: opts?.roughness ?? 0.65,
        metalness: opts?.metalness ?? 0.08,
        transparent: opts?.opacity !== undefined && opts.opacity < 1,
        opacity: opts?.opacity ?? 1,
        emissive: opts?.emissive ?? 0x000000,
        emissiveIntensity: opts?.emissive ? 0.45 : 0,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = opts?.castShadow ?? true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // 1. Base Diorama Platform + Warm Office Floor
    addBox(scene, 24.4, 0.6, 15.2, 0x1e293b, 0, -0.35, 0, { roughness: 0.9, castShadow: false });
    addBox(scene, 23.8, 0.14, 14.6, 0xd8cdb8, 0, 0, 0, { roughness: 0.85, castShadow: false });

    // Subtle carpet grid lines
    const gridHelper = new THREE.GridHelper(23.5, 24, 0xc0b39b, 0xcbc0aa);
    gridHelper.position.y = 0.08;
    gridHelper.scale.z = 14.4 / 23.5;
    scene.add(gridHelper);

    // Back & Left architectural walls with wood trim
    addBox(scene, 23.8, 3.6, 0.3, 0xede6d8, 0, 1.8, -7.2, { roughness: 0.8 });
    addBox(scene, 23.8, 0.3, 0.36, 0x785536, 0, 0.22, -7.15); // hardwood baseboard
    addBox(scene, 0.3, 3.6, 14.6, 0xe5ddcd, -11.8, 1.8, 0, { roughness: 0.8 });

    // Panoramic Sky Windows on back wall
    [-8.5, 8.2].forEach((wx) => {
      const ww = wx > 0 ? 5.6 : 4.2;
      addBox(scene, ww + 0.3, 1.8, 0.16, 0x334155, wx, 2.2, -7.02);
      addBox(scene, ww, 1.5, 0.18, 0x7dd3fc, wx, 2.2, -7.0, { emissive: 0x38bdf8, roughness: 0.2 });
    });

    // Center Wall Company Signboard
    addBox(scene, 7.6, 1.35, 0.22, 0x0f172a, -0.2, 2.35, -7.0);
    addBox(scene, 7.3, 1.1, 0.24, 0x1e293b, -0.2, 2.35, -6.97, { emissive: 0x1e3a8a });

    // Entrance Glass SMS Door on Left Wall
    addBox(scene, 0.34, 2.6, 2.4, 0x334155, -11.78, 1.35, -3.9);
    addBox(scene, 0.36, 2.3, 2.0, 0x38bdf8, -11.76, 1.35, -3.9, { opacity: 0.55, emissive: 0x0284c7 });

    // Helper: Build a sleek 3D Desk + Monitor + Chair
    const addDeskUnit = (x: number, z: number, w: number, d: number, monitorHex: number, facing: 'front' | 'back' = 'front') => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      // Tabletop
      addBox(g, w, 0.14, d, 0x8b5a2b, 0, 1.05, 0, { roughness: 0.45 });
      // Modesty front panel + legs
      addBox(g, w - 0.2, 0.85, 0.1, 0x5c3a1d, 0, 0.52, facing === 'front' ? d / 2 - 0.12 : -d / 2 + 0.12);
      addBox(g, 0.12, 1.0, d - 0.16, 0x334155, -w / 2 + 0.12, 0.5, 0);
      addBox(g, 0.12, 1.0, d - 0.16, 0x334155, w / 2 - 0.12, 0.5, 0);
      // Monitor
      addBox(g, 0.14, 0.32, 0.14, 0x1e293b, 0, 1.24, 0);
      addBox(g, 1.05, 0.65, 0.1, 0x0f172a, 0, 1.56, 0);
      addBox(g, 0.92, 0.52, 0.12, monitorHex, 0, 1.56, facing === 'front' ? -0.02 : 0.02, { emissive: monitorHex });
      scene.add(g);
    };

    const addOfficeChair = (x: number, z: number, color: number, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rotY;
      addBox(g, 0.9, 0.14, 0.9, color, 0, 0.65, 0);
      addBox(g, 0.9, 0.95, 0.14, color, 0, 1.15, -0.38);
      addBox(g, 0.16, 0.58, 0.16, 0x1e293b, 0, 0.32, 0);
      addBox(g, 0.85, 0.1, 0.85, 0x0f172a, 0, 0.08, 0);
      scene.add(g);
    };

    const addPlant = (x: number, z: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.32, 0.72, 10),
        new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.8 })
      );
      pot.position.y = 0.38;
      pot.castShadow = true;
      g.add(pot);
      const foliageMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.75 });
      const b1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), foliageMat);
      b1.position.set(0, 1.15, 0);
      b1.castShadow = true;
      g.add(b1);
      const b2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.7 }));
      b2.position.set(0.18, 1.55, -0.1);
      g.add(b2);
      scene.add(g);
    };

    // === ZONE 1: SECURITY DESK (DWIGHT BEHIND DESK!) ===
    addBox(scene, 5.4, 0.05, 4.6, 0x334155, -8.3, 0.09, -4.1, { opacity: 0.25, castShadow: false });
    addDeskUnit(-8.2, -3.0, 3.0, 1.35, 0x22c55e, 'front');
    addOfficeChair(-8.2, -4.35, 0x78350f, 0);
    // Iconic Red Stapler in Yellow Jell-O on Dwight's desk!
    addBox(scene, 0.45, 0.32, 0.42, 0xfacc15, -7.15, 1.28, -2.95, { opacity: 0.72, roughness: 0.2 });
    addBox(scene, 0.22, 0.1, 0.14, 0xdc2626, -7.15, 1.26, -2.95);
    // Rotating Security Siren Beacon on corner of Dwight's desk
    const beaconMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.26, 0.38, 12),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.65 })
    );
    beaconMesh.position.set(-9.4, 1.32, -2.85);
    scene.add(beaconMesh);
    const beaconLight = new THREE.PointLight(0x22c55e, 1.4, 7);
    beaconLight.position.set(-9.4, 1.9, -2.85);
    scene.add(beaconLight);
    beaconRef.current = { light: beaconLight, mesh: beaconMesh, timer: 0, color: 0x22c55e };

    // === ZONE 2: RECEPTION DESK (PAM BEHIND DESK) ===
    addBox(scene, 5.4, 0.05, 5.2, 0x0284c7, -8.2, 0.09, 3.3, { opacity: 0.14, castShadow: false });
    addDeskUnit(-8.2, 2.2, 3.6, 1.3, 0x38bdf8, 'back');
    addBox(scene, 3.7, 0.35, 0.18, 0xf1f5f9, -8.2, 1.3, 1.62); // sleek white reception counter riser
    addBox(scene, 0.36, 0.42, 0.36, 0xf472b6, -6.9, 1.32, 2.2); // candy jar
    addOfficeChair(-8.2, 3.55, 0xbe185d, Math.PI);
    addPlant(-10.8, 5.8);

    // === ZONE 3: VERIFICATION WING + DB CABINETS + BREAK CORNER ===
    addBox(scene, 8.6, 0.05, 4.6, 0x4f46e5, -0.5, 0.09, -4.2, { opacity: 0.12, castShadow: false });
    // Isolated Neon DB & EST Calendar Cabinets
    addBox(scene, 1.9, 2.0, 0.9, 0x0284c7, -3.2, 1.05, -6.35); // Clean DB
    addBox(scene, 1.9, 2.0, 0.9, 0x7c3aed, -0.8, 1.05, -6.35); // Realty DB
    addBox(scene, 2.0, 2.0, 0.9, 0xe11d48, 1.7, 1.05, -6.35); // EST Cal
    // Brand QA & Msg QA Desks
    addDeskUnit(-2.5, -3.5, 2.3, 1.2, 0x38bdf8, 'front');
    addOfficeChair(-2.5, -4.65, 0x0369a1, 0);
    addDeskUnit(1.2, -3.5, 2.3, 1.2, 0xf59e0b, 'front');
    addOfficeChair(1.2, -4.65, 0xb45309, 0);
    // Watercooler
    addBox(scene, 0.72, 1.2, 0.72, 0xf1f5f9, 4.0, 0.65, -6.2);
    const jug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.3, 0.68, 12),
      new THREE.MeshStandardMaterial({ color: 0x7dd3fc, opacity: 0.78, transparent: true, roughness: 0.15 })
    );
    jug.position.set(4.0, 1.58, -6.2);
    scene.add(jug);

    // === ZONE 4: GLASS CONFERENCE ROOM (4-AI JURY) ===
    addBox(scene, 8.2, 0.06, 6.2, 0x334155, -0.5, 0.09, 2.6, { opacity: 0.22, castShadow: false });
    // Glass partition walls
    addBox(scene, 8.2, 2.3, 0.12, 0x94a3b8, -0.5, 1.2, -0.45, { opacity: 0.24, roughness: 0.1, castShadow: false });
    addBox(scene, 0.12, 2.3, 6.2, 0x94a3b8, 3.6, 1.2, 2.6, { opacity: 0.24, roughness: 0.1, castShadow: false });
    addBox(scene, 8.2, 0.12, 0.16, 0x334155, -0.5, 2.36, -0.45);
    addBox(scene, 0.16, 0.12, 6.2, 0x334155, 3.6, 2.36, 2.6);
    // Mahogany Conference Table
    addBox(scene, 5.0, 0.18, 2.5, 0x7c2d12, -0.5, 1.05, 2.6, { roughness: 0.38 });
    addBox(scene, 3.8, 0.96, 1.4, 0x451a03, -0.5, 0.5, 2.6);
    // 4 Laptops on table
    [
      [-2.1, 1.9],
      [1.1, 1.9],
      [-2.1, 3.3],
      [1.1, 3.3],
    ].forEach(([lx, lz]) => {
      addBox(scene, 0.72, 0.06, 0.48, 0xe2e8f0, lx, 1.18, lz);
      addBox(scene, 0.68, 0.38, 0.05, 0x38bdf8, lx, 1.38, lz + (lz < 2.6 ? 0.2 : -0.2), { emissive: 0x0ea5e9 });
    });
    // Center Glowing Holographic Folder Prop
    const tableFolder = addBox(scene, 0.95, 0.16, 0.72, 0xfbbf24, -0.5, 1.24, 2.6, { emissive: 0xfbbf24 });
    tableFolder.visible = false;
    tableFolderRef.current = tableFolder;
    // 4 Jury Chairs
    addOfficeChair(-2.1, 0.85, 0x1e40af, 0);
    addOfficeChair(1.1, 0.85, 0x0369a1, 0);
    addOfficeChair(-2.1, 4.35, 0x065f46, Math.PI);
    addOfficeChair(1.1, 4.35, 0x6b21a8, Math.PI);

    // === ZONE 4B: SLEEPING MANAGER AI LOUNGE (GPT-5 EXECUTIVE RECLINER) ===
    addBox(scene, 2.6, 0.06, 2.6, 0xfbbf24, 5.1, 0.09, 0.55, { opacity: 0.24, castShadow: false });
    // Plush leather executive recliner
    addBox(scene, 1.45, 0.52, 1.35, 0x78350f, 5.1, 0.34, 0.55, { roughness: 0.45 });
    addBox(scene, 1.45, 1.05, 0.32, 0x92400e, 5.1, 0.95, -0.05, { roughness: 0.45 });
    addBox(scene, 0.26, 0.52, 1.35, 0x451a03, 4.32, 0.62, 0.55);
    addBox(scene, 0.26, 0.52, 1.35, 0x451a03, 5.88, 0.62, 0.55);

    // === ZONE 5: BOSS CORNER OFFICE (MICHAEL) ===
    addBox(scene, 6.2, 0.06, 5.4, 0x7f1d1d, 8.4, 0.09, -3.8, { roughness: 0.9, castShadow: false });
    addBox(scene, 0.12, 2.5, 5.8, 0x94a3b8, 5.2, 1.3, -4.1, { opacity: 0.26, castShadow: false });
    addBox(scene, 6.4, 2.5, 0.12, 0x94a3b8, 8.4, 1.3, -1.2, { opacity: 0.26, castShadow: false });
    addDeskUnit(8.5, -2.9, 3.3, 1.45, 0xfbbf24, 'front');
    addOfficeChair(8.5, -4.3, 0x0f172a, 0);
    // World's Best Boss Mug!
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.32, 10),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    mug.position.set(9.7, 1.28, -2.85);
    scene.add(mug);
    addPlant(10.8, -5.8);

    // === ZONE 6: DISPATCH DOCK + 3D SMS EXPRESS TRUCK ===
    addBox(scene, 6.8, 0.08, 4.8, 0x334155, 8.4, 0.09, 4.2, { roughness: 0.9, castShadow: false });
    for (let sx = 5.5; sx <= 11.2; sx += 1.0) {
      addBox(scene, 0.48, 0.09, 0.25, 0xfacc15, sx, 0.1, 2.0, { castShadow: false });
    }
    const truckGroup = new THREE.Group();
    truckGroup.position.set(8.6, 0, 4.3);
    // Cargo Box
    addBox(truckGroup, 3.0, 1.85, 1.75, 0xf8fafc, -0.5, 1.32, 0, { roughness: 0.35 });
    addBox(truckGroup, 3.04, 0.35, 1.78, 0x0ea5e9, -0.5, 0.72, 0);
    // Truck Cab
    addBox(truckGroup, 1.35, 1.35, 1.65, 0x0284c7, 1.68, 1.08, 0, { roughness: 0.35 });
    addBox(truckGroup, 0.3, 0.62, 1.42, 0xbae6fd, 2.26, 1.35, 0, { emissive: 0x7dd3fc });
    // Headlights
    addBox(truckGroup, 0.1, 0.22, 0.26, 0xfef08a, 2.38, 0.72, 0.55, { emissive: 0xfacc15 });
    addBox(truckGroup, 0.1, 0.22, 0.26, 0xfef08a, 2.38, 0.72, -0.55, { emissive: 0xfacc15 });
    // Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 14);
    wheelGeo.rotateX(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    [
      [-1.25, 0.85],
      [-1.25, -0.85],
      [1.55, 0.85],
      [1.55, -0.85],
    ].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.4, wz);
      w.castShadow = true;
      truckGroup.add(w);
    });
    // Paper parcels inside/loading rear of truck
    const truckPapers = addBox(truckGroup, 0.65, 0.65, 0.85, 0x38bdf8, -2.2, 0.95, 0, { emissive: 0x38bdf8 });
    truckPapers.visible = false;
    scene.add(truckGroup);
    truckRef.current = { group: truckGroup, papers: truckPapers, state: 'parked', timer: 0 };

    // === BUILD 3D CHARACTERS (Stylized Studio Figurines) ===
    const clickableRoots: Array<{ key: string; root: THREE.Object3D }> = [];

    const createCharacter = (cfg: {
      key: string;
      label: string;
      x: number;
      z: number;
      rotY: number;
      skin: number;
      hair: number;
      shirt: number;
      jacket?: number;
      tie?: number;
      glasses?: boolean;
      sleeping?: boolean;
      bobOffset: number;
    }): Agent3D => {
      const g = new THREE.Group();
      g.position.set(cfg.x, 0, cfg.z);
      g.rotation.y = cfg.rotY;
      g.userData = { entityKey: cfg.key };

      // Legs
      const leftLeg = addBox(g, 0.28, 0.68, 0.28, 0x1e293b, -0.18, 0.36, 0);
      const rightLeg = addBox(g, 0.28, 0.68, 0.28, 0x1e293b, 0.18, 0.36, 0);
      // Torso + Jacket + Tie
      addBox(g, 0.82, 0.88, 0.46, cfg.jacket ?? cfg.shirt, 0, 1.12, 0, { roughness: 0.55 });
      if (cfg.jacket) {
        addBox(g, 0.26, 0.82, 0.49, cfg.shirt, 0, 1.12, 0.02);
      }
      if (cfg.tie) {
        addBox(g, 0.12, 0.64, 0.52, cfg.tie, 0, 1.08, 0.04);
      }
      // Arms
      addBox(g, 0.22, 0.72, 0.26, cfg.jacket ?? cfg.shirt, -0.54, 1.1, 0);
      addBox(g, 0.22, 0.72, 0.26, cfg.jacket ?? cfg.shirt, 0.54, 1.1, 0);
      // Head
      const head = addBox(g, 0.68, 0.66, 0.64, cfg.skin, 0, 1.92, 0, { roughness: 0.6 });
      // Hair cap
      addBox(g, 0.74, 0.24, 0.7, cfg.hair, 0, 2.26, -0.02, { roughness: 0.8 });
      // Eyes
      addBox(g, 0.1, 0.1, 0.06, 0x0f172a, -0.15, 1.96, 0.32, { castShadow: false });
      addBox(g, 0.1, 0.1, 0.06, 0x0f172a, 0.15, 1.96, 0.32, { castShadow: false });
      if (cfg.glasses) {
        addBox(g, 0.56, 0.14, 0.08, 0x334155, 0, 1.96, 0.35, { opacity: 0.65, castShadow: false });
      }
      // Carried Folder
      const folderMesh = addBox(g, 0.45, 0.32, 0.12, 0x38bdf8, 0.55, 1.12, 0.36, { emissive: 0x38bdf8 });
      folderMesh.visible = false;

      scene.add(g);
      clickableRoots.push({ key: cfg.key, root: g });

      return {
        key: cfg.key,
        label: cfg.label,
        group: g,
        head,
        leftLeg,
        rightLeg,
        folderMesh,
        homePos: new THREE.Vector3(cfg.x, 0, cfg.z),
        baseRotY: cfg.rotY,
        waypoints: [],
        workingTimer: 0,
        sleeping: Boolean(cfg.sleeping),
        bubble: '',
        bubbleColor: '#38bdf8',
        bubbleTimer: 0,
        bobOffset: cfg.bobOffset,
      };
    };

    agentsRef.current = {
      dwight: createCharacter({
        key: 'dwight',
        label: 'DWIGHT (SEC)',
        x: -8.2,
        z: -4.25, // BEHIND his security desk!
        rotY: 0,
        skin: 0xf7cfa9,
        hair: 0x6b4423,
        shirt: 0xeab308,
        tie: 0x713f12,
        glasses: true,
        bobOffset: 0,
      }),
      pam: createCharacter({
        key: 'pam',
        label: 'PAM (CRM)',
        x: -8.2,
        z: 3.4, // Behind reception desk!
        rotY: Math.PI,
        skin: 0xfad7bc,
        hair: 0x9a4d24,
        shirt: 0xf9a8d4,
        jacket: 0xec4899,
        bobOffset: 1.1,
      }),
      brand_ver: createCharacter({
        key: 'brand_ver',
        label: 'BRAND QA',
        x: -2.5,
        z: -4.55,
        rotY: 0,
        skin: 0xf1c29b,
        hair: 0x1e293b,
        shirt: 0x38bdf8,
        tie: 0x0369a1,
        bobOffset: 2.0,
      }),
      msg_ver: createCharacter({
        key: 'msg_ver',
        label: 'MSG QA',
        x: 1.2,
        z: -4.55,
        rotY: 0,
        skin: 0xd99b6c,
        hair: 0x111827,
        shirt: 0xf59e0b,
        tie: 0x92400e,
        glasses: true,
        bobOffset: 2.7,
      }),
      claude: createCharacter({
        key: 'claude',
        label: 'CLAUDE SONNET',
        x: -2.1,
        z: 1.0,
        rotY: 0,
        skin: 0xf4c7a1,
        hair: 0x78350f,
        shirt: 0xfef3c7,
        jacket: 0xd97706,
        tie: 0x92400e,
        bobOffset: 3.4,
      }),
      gemini: createCharacter({
        key: 'gemini',
        label: 'GEMINI',
        x: 1.1,
        z: 1.0,
        rotY: 0,
        skin: 0xf8d5b8,
        hair: 0x0f172a,
        shirt: 0xe0f2fe,
        jacket: 0x0284c7,
        tie: 0x0369a1,
        bobOffset: 4.1,
      }),
      gpt: createCharacter({
        key: 'gpt',
        label: 'GPT',
        x: -2.1,
        z: 4.2,
        rotY: Math.PI,
        skin: 0xe2a878,
        hair: 0x1f2937,
        shirt: 0xd1fae5,
        jacket: 0x059669,
        tie: 0x065f46,
        bobOffset: 4.9,
      }),
      deepseek: createCharacter({
        key: 'deepseek',
        label: 'DEEPSEEK',
        x: 1.1,
        z: 4.2,
        rotY: Math.PI,
        skin: 0xf5cba7,
        hair: 0x1e1b4b,
        shirt: 0xede9fe,
        jacket: 0x7c3aed,
        tie: 0x4c1d95,
        glasses: true,
        bobOffset: 5.5,
      }),
      manager: createCharacter({
        key: 'manager',
        label: 'AI MGR (GPT-5)',
        x: 5.1,
        z: 0.55,
        rotY: -0.45,
        skin: 0xf0c29e,
        hair: 0xcbd5e1,
        shirt: 0xfef3c7,
        jacket: 0x111827,
        tie: 0xfbbf24,
        glasses: true,
        sleeping: true,
        bobOffset: 6.1,
      }),
      michael: createCharacter({
        key: 'michael',
        label: 'MICHAEL (BOSS)',
        x: 8.5,
        z: -4.15,
        rotY: 0,
        skin: 0xf4c9a8,
        hair: 0x111827,
        shirt: 0xffffff,
        jacket: 0x1e293b,
        tie: 0xef4444,
        bobOffset: 6.8,
      }),
    };

    // === BANDIT THE 3D GINGER CAT ===
    const catGroup = new THREE.Group();
    catGroup.position.set(-4.2, 0, -0.5);
    addBox(catGroup, 0.65, 0.36, 0.36, 0xf97316, 0, 0.28, 0);
    addBox(catGroup, 0.38, 0.34, 0.34, 0xfb923c, 0.38, 0.44, 0);
    addBox(catGroup, 0.1, 0.14, 0.1, 0xea580c, 0.42, 0.65, -0.1);
    addBox(catGroup, 0.1, 0.14, 0.1, 0xea580c, 0.42, 0.65, 0.1);
    const catTail = addBox(catGroup, 0.42, 0.1, 0.1, 0xea580c, -0.45, 0.42, 0);
    scene.add(catGroup);
    catRef.current.group = catGroup;
    catRef.current.tail = catTail;
    clickableRoots.push({ key: 'bandit', root: catGroup });
    clickableRoots.push({ key: 'truck', root: truckGroup });

    // Resize observer
    const handleResize = () => {
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 380;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    // Orbit Drag + Zoom + Click Raycast
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const onPointerDown = (e: PointerEvent) => {
      cameraStateRef.current.dragging = true;
      cameraStateRef.current.lastX = e.clientX;
      cameraStateRef.current.lastY = e.clientY;
      cameraStateRef.current.dragMoved = 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!cameraStateRef.current.dragging) return;
      const dx = e.clientX - cameraStateRef.current.lastX;
      const dy = e.clientY - cameraStateRef.current.lastY;
      cameraStateRef.current.lastX = e.clientX;
      cameraStateRef.current.lastY = e.clientY;
      cameraStateRef.current.dragMoved += Math.hypot(dx, dy);
      cameraStateRef.current.targetAzimuth -= dx * 0.006;
      cameraStateRef.current.targetPolar = Math.max(
        0.45,
        Math.min(1.22, cameraStateRef.current.targetPolar - dy * 0.005)
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = cameraStateRef.current.dragMoved < 6;
      cameraStateRef.current.dragging = false;
      if (!wasClick) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(
        clickableRoots.map((c) => c.root),
        true
      );
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        let foundKey: string | null = null;
        while (obj) {
          const match = clickableRoots.find((c) => c.root === obj);
          if (match) {
            foundKey = match.key;
            break;
          }
          obj = obj.parent;
        }
        if (foundKey) {
          if (soundEnabledRef.current) playOfficeSfx('click');
          handleEntityInspect(foundKey);
          return;
        }
      }
      setInspected(null);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraStateRef.current.targetDistance = Math.max(
        16,
        Math.min(36, cameraStateRef.current.targetDistance + e.deltaY * 0.015)
      );
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const handleEntityInspect = (key: string) => {
      const models = activeModels;
      const profiles: Record<string, InspectedEntity> = {
        dwight: {
          key: 'dwight',
          title: 'DWIGHT — Security Officer',
          role: '4-Layer Threat Shield + VIP Triage',
          model: 'Magic Bytes + EICAR + URLhaus + Prompt-Injection Shield',
          desc: 'Sits behind his Security Desk guarding the SMS door. Auto-replies with a malicious-content alert on threats, enforces CRM blocklists, and wakes the Sleeping GPT-5 Manager for VIP deals!',
        },
        pam: {
          key: 'pam',
          title: 'PAM — Reception AI & Customer CRM',
          role: 'Multilingual Drafting (EN/ES/+) + Client Directory',
          model: models?.support || 'openai/gpt-4o-mini',
          desc: 'Reads Neon DB Brand Guidelines & Live EST Calendar, replies automatically in the customer’s exact language, and manages the live Customer Registry!',
          hasCrmLink: true,
        },
        brand_ver: {
          key: 'brand_ver',
          title: 'BRAND QA — Coherence Specialist',
          role: 'Pre-Jury Brand & Isolation Gate',
          model: 'Neon DB Guidelines Check',
          desc: 'Verifies USD pricing, EST dates, and strict tenant isolation between Cleaning and Real Estate.',
        },
        msg_ver: {
          key: 'msg_ver',
          title: 'MSG QA — Context Specialist',
          role: 'Language & Thread Continuity Gate',
          model: 'Multi-Turn Memory Check',
          desc: 'Ensures Pam answers in the customer’s language and remembers their SMS history & attachments.',
        },
        claude: {
          key: 'claude',
          title: 'CLAUDE SONNET — Juror #1 (Brand Guardian)',
          role: 'Pillar 1: Brand Voice & Official Claims',
          model: models?.claude || 'anthropic/claude-sonnet-5.5',
          desc: 'Votes on all 4 concordance pillars with special authority over brand tone, USD pricing, and promises.',
        },
        gemini: {
          key: 'gemini',
          title: 'GEMINI — Juror #2 (Context & Calendar)',
          role: 'Pillar 2: Chat Memory, Language & EST Slots',
          model: models?.gemini || 'google/gemini-3.8-flash',
          desc: 'Checks Neon Calendar accuracy, MM/DD/YYYY formatting, attachments, and language continuity.',
        },
        gpt: {
          key: 'gpt',
          title: 'GPT — Juror #3 (Sales Tone & Clarity)',
          role: 'Pillar 3: Customer Experience & Conciseness',
          model: models?.gpt || 'openai/gpt-4o-mini',
          desc: 'Scores warmth, clarity, natural bilingual fluency, and crisp SMS call-to-action.',
        },
        deepseek: {
          key: 'deepseek',
          title: 'DEEPSEEK — Juror #4 (Policy & Risk)',
          role: 'Pillar 4: Tenant Isolation & Discount Caps',
          model: models?.deepseek || 'deepseek/deepseek-chat',
          desc: 'Catches unauthorized discounts, legal traps, and cross-company leaks.',
        },
        manager: {
          key: 'manager',
          title: 'AI MANAGER — Sleeping High-Tier Supervisor',
          role: 'VIP & Split-Jury Executive Oversight',
          model: models?.manager || 'openai/gpt-5',
          desc: 'Naps in his leather recliner to save compute until Dwight detects a VIP / High-Importance message — then wakes up to audit all 4 jurors!',
        },
        michael: {
          key: 'michael',
          title: 'MICHAEL — Regional Boss (Human-in-the-Loop)',
          role: 'Executive Approval, Edit, Rewrite & No-Reply Order',
          model: 'Human Executive Authority',
          desc: 'Approves, edits, asks Pam to rewrite, blocks bad senders, or dismisses with a 1-click "Do Not Reply" order.',
        },
        bandit: {
          key: 'bandit',
          title: 'BANDIT — Office Mascot Cat',
          role: 'Chief Morale Officer',
          model: '100% Pure Ginger Tabby',
          desc: 'Patrols the 3D bullpen, hisses at security threats, and celebrates every SMS truck dispatch.',
        },
        truck: {
          key: 'truck',
          title: 'SMS POST EXPRESS (3D Dispatch Truck)',
          role: 'Outbound Delivery Engine',
          model: 'Demo Test Mode / Twilio Ready',
          desc: 'Loads verified & approved SMS packets and drives out of the loading bay to deliver customer replies.',
        },
      };

      const ag = agentsRef.current[key];
      if (ag) {
        const quips = AMBIENT_QUIPS[key];
        ag.bubble = ag.sleeping
          ? 'ZZZ... VIPs ONLY!'
          : quips?.[Math.floor(Math.random() * quips.length)] || 'AT YOUR SERVICE!';
        ag.bubbleColor = ag.sleeping ? '#fbbf24' : '#38bdf8';
        ag.bubbleTimer = 110;
      } else if (key === 'bandit') {
        catRef.current.bubble = 'PRRR! 🐱';
        catRef.current.bubbleTimer = 110;
      }
      setInspected(profiles[key] || null);
    };

    // Ambient lively banter timer so the office feels ALIVE!
    const banterInterval = window.setInterval(() => {
      const keys = Object.keys(AMBIENT_QUIPS);
      const pick = keys[Math.floor(Math.random() * keys.length)];
      if (pick === 'bandit') {
        if (catRef.current.bubbleTimer <= 0) {
          const list = AMBIENT_QUIPS.bandit;
          catRef.current.bubble = list[Math.floor(Math.random() * list.length)];
          catRef.current.bubbleTimer = 110;
        }
        return;
      }
      const a = agentsRef.current[pick];
      if (a && a.bubbleTimer <= 0 && a.waypoints.length === 0) {
        const list = AMBIENT_QUIPS[pick];
        a.bubble = list[Math.floor(Math.random() * list.length)];
        a.bubbleColor = a.sleeping ? '#93c5fd' : '#e2e8f0';
        a.bubbleTimer = 115;
      }
    }, 6500);

    // Animation loop
    let animId = 0;
    let frame = 0;
    const projVec = new THREE.Vector3();

    const animate = () => {
      frame++;
      updateCamera();

      // Update Security Beacon
      const b = beaconRef.current;
      const bLight = b.light;
      const bMesh = b.mesh;
      if (bLight && bMesh) {
        if (b.timer > 0) {
          b.timer--;
          const pulse = (Math.sin(frame * 0.35) + 1) * 0.5;
          bLight.color.setHex(b.color);
          bLight.intensity = 1.2 + pulse * 2.8;
          const mat = bMesh.material as THREE.MeshStandardMaterial;
          mat.color.setHex(b.color);
          mat.emissive.setHex(b.color);
          mat.emissiveIntensity = 0.6 + pulse * 1.4;
        } else {
          bLight.color.setHex(0x22c55e);
          bLight.intensity = 0.8;
          const mat = bMesh.material as THREE.MeshStandardMaterial;
          mat.color.setHex(0x22c55e);
          mat.emissive.setHex(0x22c55e);
          mat.emissiveIntensity = 0.4;
        }
      }

      // Spin table folder gently when active
      if (tableFolderRef.current?.visible) {
        tableFolderRef.current.rotation.y += 0.04;
        tableFolderRef.current.position.y = 1.28 + Math.sin(frame * 0.12) * 0.08;
      }

      // Update 3D Truck
      const tr = truckRef.current;
      if (tr.group) {
        if (tr.state === 'loading') {
          tr.timer--;
          if (tr.timer <= 0) tr.state = 'driving_out';
        } else if (tr.state === 'driving_out') {
          tr.group.position.x += 0.16;
          tr.group.position.y = Math.abs(Math.sin(frame * 0.5)) * 0.05;
          if (tr.group.position.x > 17) {
            tr.state = 'returning';
            if (tr.papers) tr.papers.visible = false;
          }
        } else if (tr.state === 'returning') {
          tr.group.position.x -= 0.11;
          tr.group.position.y = Math.abs(Math.sin(frame * 0.4)) * 0.04;
          if (tr.group.position.x <= 8.6) {
            tr.group.position.x = 8.6;
            tr.group.position.y = 0;
            tr.state = 'parked';
          }
        }
      }

      // Update Bandit the 3D Cat
      const cat = catRef.current;
      if (cat.group && cat.tail) {
        const dist = cat.group.position.distanceTo(cat.target);
        if (dist > 0.15) {
          const dir = cat.target.clone().sub(cat.group.position).normalize();
          cat.group.position.addScaledVector(dir, 0.032);
          cat.group.rotation.y = Math.atan2(-dir.z, dir.x);
          cat.group.position.y = Math.abs(Math.sin(frame * 0.25)) * 0.06;
        } else {
          cat.group.position.y = 0;
          cat.pauseTimer--;
          if (cat.pauseTimer <= 0) {
            const spots = [
              new THREE.Vector3(-4.5, 0, -0.5),
              new THREE.Vector3(-5.2, 0, 3.6),
              new THREE.Vector3(3.8, 0, -2.5),
              new THREE.Vector3(4.5, 0, 4.8),
              new THREE.Vector3(-0.5, 0, -1.6),
            ];
            cat.target.copy(spots[Math.floor(Math.random() * spots.length)]);
            cat.pauseTimer = 140 + Math.floor(Math.random() * 140);
          }
        }
        cat.tail.rotation.z = Math.sin(frame * 0.16) * 0.4;
        if (cat.bubbleTimer > 0) cat.bubbleTimer--;
      }

      // Update all 10 3D Agents
      for (const a of Object.values(agentsRef.current)) {
        let walking = false;
        if (a.waypoints.length > 0) {
          const next = a.waypoints[0];
          const dist = a.group.position.distanceTo(next);
          if (dist > 0.18) {
            walking = true;
            const dir = next.clone().sub(a.group.position).normalize();
            a.group.position.addScaledVector(dir, 0.11);
            a.group.rotation.y = Math.atan2(dir.x, dir.z);
          } else {
            a.group.position.copy(next);
            a.waypoints.shift();
            if (a.waypoints.length === 0) {
              a.group.rotation.y = a.baseRotY;
              if (a.group.position.distanceTo(a.homePos) < 0.3) {
                a.folderMesh.visible = false;
              }
            }
          }
        }

        if (a.workingTimer > 0) a.workingTimer--;
        if (a.bubbleTimer > 0) a.bubbleTimer--;

        if (walking) {
          const stride = Math.sin(frame * 0.35) * 0.45;
          a.leftLeg.rotation.x = stride;
          a.rightLeg.rotation.x = -stride;
          a.group.position.y = Math.abs(Math.sin(frame * 0.35)) * 0.08;
          a.group.rotation.x = 0;
        } else {
          a.leftLeg.rotation.x = 0;
          a.rightLeg.rotation.x = 0;
          a.group.position.y =
            a.workingTimer > 0
              ? Math.abs(Math.sin(frame * 0.32 + a.bobOffset)) * 0.06
              : Math.sin(frame * 0.05 + a.bobOffset) * 0.02;
          // Sleeping Manager tilts back cozily in his leather recliner!
          a.group.rotation.x = a.sleeping ? -0.35 : 0;
          a.head.rotation.x = a.sleeping ? 0.25 + Math.sin(frame * 0.06) * 0.08 : 0;
        }
      }

      renderer.render(scene, camera);

      // Project 3D positions -> HTML floating badges & bubbles every 3 frames for crisp 60fps
      if (frame % 3 === 0) {
        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        const nextTags: ProjectedTag[] = [];

        for (const a of Object.values(agentsRef.current)) {
          projVec.set(a.group.position.x, a.group.position.y + 2.65, a.group.position.z);
          projVec.project(camera);
          const visible = projVec.z < 1;
          nextTags.push({
            key: a.key,
            label: a.label,
            x: (projVec.x * 0.5 + 0.5) * w,
            y: (-projVec.y * 0.5 + 0.5) * h,
            sleeping: a.sleeping && a.waypoints.length === 0,
            bubble: a.bubbleTimer > 0 ? a.bubble : '',
            bubbleColor: a.bubbleColor,
            visible,
          });
        }

        if (cat.group) {
          projVec.set(cat.group.position.x, cat.group.position.y + 1.0, cat.group.position.z);
          projVec.project(camera);
          nextTags.push({
            key: 'bandit',
            label: 'BANDIT 🐱',
            x: (projVec.x * 0.5 + 0.5) * w,
            y: (-projVec.y * 0.5 + 0.5) * h,
            sleeping: false,
            bubble: cat.bubbleTimer > 0 ? cat.bubble : '',
            bubbleColor: '#fb923c',
            visible: projVec.z < 1,
          });
        }
        setTags(nextTags);
      }

      animId = requestAnimationFrame(animate);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      clearInterval(banterInterval);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.dispose();
    };
  }, []);

  const resetCamera = () => {
    cameraStateRef.current.targetAzimuth = 0.62;
    cameraStateRef.current.targetPolar = 0.92;
    cameraStateRef.current.targetDistance = 26;
  };

  const scoredTickets = tickets.filter((t) => t.avgOverallScore > 0);
  const avgJuryPct = scoredTickets.length
    ? Math.round(scoredTickets.reduce((s, t) => s + t.avgOverallScore, 0) / scoredTickets.length)
    : 100;
  const selfCorrected = tickets.filter((t) => t.attempts > 1).length;
  const autoSentCount = tickets.filter((t) => t.status === 'auto_sent').length;
  const autoPilotRate = tickets.length ? Math.round((autoSentCount / tickets.length) * 100) : 0;

  const speaker = currentEvent?.speaker || 'MINI OFFICE 3D HQ';
  const dialogText =
    currentEvent?.message ||
    'Drag to orbit the 3D office! Click Pam to open the Customer Registry (CRM), click any AI agent to inspect them, or launch Live Multi-Client Test above.';
  const pill = currentEvent?.statusPill || '3D LIVE • READY';

  return (
    <div className="flex flex-col justify-between rounded-2xl overflow-hidden office-shell bg-[#0c1220] h-full min-h-[500px]">
      {/* Top Bar */}
      <div className="bg-[#131d31] px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] border-b border-slate-700/70 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-300 font-bold text-[10px]">
            3D HQ
          </span>
          <span className="font-bold text-slate-100 truncate">
            {activeOrg.name} — Interactive 3D Multi-AI Floor
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={resetCamera}
            title="Reset 3D camera angle"
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-semibold flex items-center gap-1 border border-slate-600/60"
          >
            <RotateCcw className="w-3 h-3" /> Reset View
          </button>
          <span className="font-mono text-[10px] text-slate-400 hidden sm:inline">
            Tickets: <strong className="text-white">{totalProcessed}</strong> • Blocked:{' '}
            <strong className="text-rose-400">{totalBlocked}</strong>
          </span>
        </div>
      </div>

      {/* Executive KPI Strip */}
      <div className="bg-[#0b111d] px-3 py-1.5 border-b border-slate-800 grid grid-cols-4 gap-2 text-[10px] font-mono shrink-0">
        <div className="text-center">
          <span className="text-slate-400">JURY AVG </span>
          <strong className="text-emerald-400">{avgJuryPct}%</strong>
        </div>
        <div className="text-center">
          <span className="text-slate-400">SELF-FIXED </span>
          <strong className="text-sky-400">{selfCorrected}</strong>
        </div>
        <div className="text-center">
          <span className="text-slate-400">BLOCKED </span>
          <strong className="text-rose-400">{totalBlocked}</strong>
        </div>
        <div className="text-center">
          <span className="text-slate-400">AUTO-PILOT </span>
          <strong className="text-amber-400">{autoPilotRate}%</strong>
        </div>
      </div>

      {/* 3D Viewport + Projected Floating Labels */}
      <div className="w-full flex-1 min-h-0 relative bg-[#0b101d] overflow-hidden select-none">
        {webglError ? (
          <div className="h-full flex items-center justify-center text-slate-400 text-xs p-6 text-center">
            WebGL 3D is disabled in this browser — the AI pipeline, CRM, and Boss approval queue still work at 100%.
          </div>
        ) : (
          <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        )}

        {/* Floating 3D-Projected Labels & Speech Bubbles */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {tags.map(
            (t) =>
              t.visible && (
                <div
                  key={t.key}
                  style={{
                    transform: `translate(-50%, -100%) translate(${Math.round(t.x)}px, ${Math.round(t.y)}px)`,
                  }}
                  className="absolute top-0 left-0 flex flex-col items-center gap-0.5 will-change-transform"
                >
                  {t.bubble && (
                    <div
                      style={{ borderLeftColor: t.bubbleColor }}
                      className="px-2 py-0.5 rounded-md bg-slate-950/95 text-white text-[10px] font-semibold shadow-lg border border-slate-700 border-l-[3px] whitespace-nowrap max-w-[175px] truncate"
                    >
                      {t.bubble}
                    </div>
                  )}
                  <div className="px-1.5 py-0.5 rounded bg-slate-950/80 backdrop-blur-sm border border-slate-700/70 text-[9px] font-mono font-bold text-slate-100 whitespace-nowrap shadow">
                    {t.label}
                    {t.sleeping ? ' 💤' : ''}
                  </div>
                </div>
              )
          )}
        </div>

        {/* Camera Hint Pill */}
        <div className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/75 border border-slate-700/60 text-[10px] text-slate-300">
          🖱️ Drag to orbit 3D • Scroll to zoom • Click Pam for CRM
        </div>

        {/* Clickable Character Inspector Overlay */}
        {inspected && (
          <div className="absolute bottom-2.5 left-2.5 right-2.5 bg-[#0d1526]/95 border border-sky-400/60 rounded-xl p-3 text-xs shadow-2xl backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-bold text-amber-300 text-xs">{inspected.title}</div>
                <div className="text-[11px] text-sky-300 font-medium">
                  {inspected.role} • <span className="text-emerald-300 font-mono text-[10px]">{inspected.model}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspected(null)}
                className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold hover:bg-slate-700"
              >
                ✕
              </button>
            </div>
            <p className="text-[11px] text-slate-200 mt-1.5 leading-snug">{inspected.desc}</p>
            {inspected.hasCrmLink && (
              <button
                type="button"
                onClick={() => {
                  setInspected(null);
                  onOpenCustomerRegistry();
                }}
                className="mt-2 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-[11px] inline-flex items-center gap-1.5 shadow"
              >
                <Users className="w-3.5 h-3.5" /> Open Customer Registry (CRM)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Live Executive Narrator Bar */}
      <div className="office-narrator px-3.5 py-2.5 flex flex-col justify-between min-h-[96px] shrink-0">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
          <span className="font-mono font-bold text-sky-300 text-xs truncate">▶ {speaker}</span>
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 shrink-0">
            {pill}
          </span>
        </div>
        <div className="text-xs text-slate-100 leading-snug my-1.5 line-clamp-2">{dialogText}</div>
        <div className="flex items-center justify-between text-[10px] text-slate-400 flex-wrap gap-1">
          <span>🛡️ Dwight • 🎧 Pam (CRM) • ⚖️ 4-AI Jury • 💤 GPT-5 Mgr • 👑 Boss • 🚚 3D Truck</span>
          <span className="text-sky-400 font-semibold">
            {activeOrg.approvalMode === 'baa' ? 'BAA Mode' : 'Auto-Pilot Mode'}
          </span>
        </div>
      </div>
    </div>
  );
};
