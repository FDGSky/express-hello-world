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

type AvatarStyle =
  | 'claude_orb'
  | 'gemini_crystal'
  | 'gpt_poly'
  | 'deepseek_cube'
  | 'manager_spire'
  | 'pam_grid'
  | 'meta_visor'
  | 'kimi_dome'
  | 'dwight_tactical'
  | 'human_boss';

interface Agent3D {
  key: string;
  label: string;
  accentHex: string;
  group: THREE.Group;
  headGroup: THREE.Group;
  visorMat?: THREE.MeshStandardMaterial;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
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
  accentHex: string;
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
    'Eyes locked on the SMS door.',
    'Identity theft is NOT a joke!',
    'My stapler is safe in Jell-O.',
  ],
  pam: [
    'Click me for Customer CRM!',
    'Neon DB & EST Calendar live!',
    'English & Español ready!',
    'Reception desk is spotless.',
  ],
  brand_ver: ['Brand voice: 100% locked.', 'USD & EST checks active.'],
  msg_ver: ['Thread memory synced.', 'Language auto-match ON.'],
  claude: ['Brand voice: razor sharp.', 'Zero unapproved claims.', 'Claude Sonnet online.'],
  gemini: ['Checking chat history...', 'EST slots verified.', 'Multilingual context: ON.'],
  gpt: ['Keeping SMS warm & crisp.', 'Tone check: 10/10.', 'Ready to audit drafts!'],
  deepseek: ['No cross-business leaks!', 'Discount caps locked.', 'Policy shield active.'],
  manager: ['Zzz... wake me for VIPs.', 'Zzz... saving GPT-5 tokens...', 'Zzz... $500K+ only...'],
  michael: ['World’s Best Boss.', 'Coffee is hot. Ready!', 'Approve, Edit, or No Reply!'],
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
    target: new THREE.Vector3(-7.6, 0, -1.6),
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
  const beaconRef = useRef<{
    light: THREE.PointLight | null;
    mesh: THREE.Mesh | null;
    timer: number;
    color: number;
  }>({
    light: null,
    mesh: null,
    timer: 0,
    color: 0x22c55e,
  });
  const tableFolderRef = useRef<THREE.Mesh | null>(null);

  // Wider, airy camera framing for the spacious 34 x 22 studio layout
  const cameraStateRef = useRef({
    azimuth: 0.48,
    polar: 0.88,
    distance: 35.5,
    targetAzimuth: 0.48,
    targetPolar: 0.88,
    targetDistance: 35.5,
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

  // Choreography triggers across the spacious 34 x 22 3D office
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
        walk('dwight', [[-15.2, -5.8], [ag.dwight.homePos.x, ag.dwight.homePos.z]], folderHex);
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
        walk(
          'dwight',
          [[-8.4, -4.4], [-8.4, 3.6], [ag.dwight.homePos.x, ag.dwight.homePos.z]],
          folderHex
        );
        break;

      case 'manager_waking':
        sfx('boss_bell');
        beaconRef.current.color = 0xfbbf24;
        beaconRef.current.timer = 180;
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 150;
        setBubble('dwight', 'CODE GOLD! WAKE GPT-5!', '#fbbf24', 150);
        setBubble('manager', 'AWAKE! VIP ALERT! ⚡', '#fbbf24', 180);
        break;

      case 'agent_drafting':
        ag.pam.workingTimer = 120;
        ag.brand_ver.workingTimer = 110;
        ag.msg_ver.workingTimer = 110;
        walk(
          'pam',
          [[-8.2, 3.6], [-8.2, -3.2], [-4.2, -3.2], [ag.pam.homePos.x, ag.pam.homePos.z]],
          folderHex
        );
        setBubble('pam', 'DB + CAL → DRAFTING!', '#f472b6', 150);
        setBubble('brand_ver', 'BRAND CHECK ✓', '#22d3ee', 150);
        setBubble('msg_ver', 'LANG + CONTEXT ✓', '#fbbf24', 150);
        break;

      case 'jury_deliberating':
        sfx('jury');
        if (tableFolderRef.current) {
          (tableFolderRef.current.material as THREE.MeshStandardMaterial).color.setHex(folderHex);
          tableFolderRef.current.visible = true;
        }
        walk(
          'brand_ver',
          [[-7.2, -3.2], [-7.2, 4.2], [-4.8, 4.2], [ag.brand_ver.homePos.x, ag.brand_ver.homePos.z]],
          folderHex
        );
        ag.claude.workingTimer = 160;
        ag.gemini.workingTimer = 160;
        ag.gpt.workingTimer = 160;
        ag.deepseek.workingTimer = 160;
        setBubble('claude', '1. BRAND VOICE?', '#f97316', 130);
        setTimeout(() => setBubble('gemini', '2. CONTEXT & CAL?', '#3b82f6', 130), 260);
        setTimeout(() => setBubble('gpt', '3. SALES TONE?', '#e2e8f0', 130), 520);
        setTimeout(() => setBubble('deepseek', '4. POLICY RISK?', '#22c55e', 130), 780);
        break;

      case 'manager_overseeing':
        sfx('jury');
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 170;
        walk(
          'manager',
          [[4.8, 4.2], [4.8, 2.0], [ag.manager.homePos.x, ag.manager.homePos.z]],
          0xfbbf24
        );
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
        walk(
          'claude',
          [[-7.2, 4.2], [-7.2, -1.6], [7.4, -3.6], [-7.2, -1.6], [ag.claude.homePos.x, ag.claude.homePos.z]],
          folderHex
        );
        ag.michael.workingTimer = 130;
        setBubble('michael', 'WORLD’S BEST BOSS ON IT!', '#fbbf24', 210);
        setTimeout(() => {
          if (ag.manager) ag.manager.sleeping = true;
        }, 2800);
        if (currentEvent.jurorVotes) {
          for (const v of currentEvent.jurorVotes) {
            setBubble(
              v.jurorId,
              `${v.overallScore}% ${v.vote === 'approve' ? '✓' : '⚠'}`,
              v.vote === 'approve' ? '#4ade80' : '#fbbf24',
              175
            );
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
        walk('claude', [[5.6, 6.6], [9.4, 6.6], [ag.claude.homePos.x, ag.claude.homePos.z]], folderHex);
        triggerTruck(folderHex);
        catRef.current.bubble = 'PURR ♥';
        catRef.current.bubbleTimer = 130;
        break;

      case 'boss_approved':
        sfx('approve_truck');
        walk(
          'michael',
          [[7.6, -3.2], [7.6, 5.8], [9.6, 6.6], [7.6, -3.2], [ag.michael.homePos.x, ag.michael.homePos.z]],
          0x22c55e
        );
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
    renderer.toneMappingExposure = 1.14;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);
    scene.fog = new THREE.FogExp2(0x0b1120, 0.0085);

    const camera = new THREE.PerspectiveCamera(34, 16 / 10, 0.5, 160);
    const lookTarget = new THREE.Vector3(0.2, 0.7, 0.4);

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

    // Warm crisp diorama lighting that makes low-poly facets POP!
    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 0.95);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.45);
    sun.position.set(18, 28, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 22;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.5);
    rimLight.position.set(-18, 12, -14);
    scene.add(rimLight);

    // Helper mesh builders
    const addBox = (
      parent: THREE.Object3D,
      w: number,
      h: number,
      d: number,
      color: number,
      x: number,
      y: number,
      z: number,
      opts?: {
        roughness?: number;
        metalness?: number;
        opacity?: number;
        emissive?: number;
        emissiveIntensity?: number;
        castShadow?: boolean;
        flatShading?: boolean;
      }
    ) => {
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: opts?.roughness ?? 0.65,
        metalness: opts?.metalness ?? 0.08,
        flatShading: opts?.flatShading ?? false,
        transparent: opts?.opacity !== undefined && opts.opacity < 1,
        opacity: opts?.opacity ?? 1,
        emissive: opts?.emissive ?? 0x000000,
        emissiveIntensity: opts?.emissiveIntensity ?? (opts?.emissive ? 0.5 : 0),
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = opts?.castShadow ?? true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // 1. SPACIOUS 34 x 22 DIORAMA FLOOR & ARCHITECTURAL WALLS
    addBox(scene, 34.8, 0.7, 22.8, 0x1e293b, 0, -0.42, 0, { roughness: 0.9, castShadow: false });
    addBox(scene, 34.0, 0.14, 22.0, 0xd8cdb8, 0, 0, 0, { roughness: 0.85, castShadow: false });

    const gridHelper = new THREE.GridHelper(33.6, 30, 0xc0b39b, 0xcbc0aa);
    gridHelper.position.y = 0.08;
    gridHelper.scale.z = 21.6 / 33.6;
    scene.add(gridHelper);

    // Back & Left walls with hardwood trim
    addBox(scene, 34.0, 4.0, 0.34, 0xede6d8, 0, 2.0, -10.85, { roughness: 0.8 });
    addBox(scene, 34.0, 0.34, 0.4, 0x785536, 0, 0.24, -10.78);
    addBox(scene, 0.34, 4.0, 22.0, 0xe5ddcd, -16.85, 2.0, 0, { roughness: 0.8 });

    // Panoramic Sunlit Windows
    [-12.2, 12.2].forEach((wx) => {
      const ww = wx > 0 ? 7.2 : 5.6;
      addBox(scene, ww + 0.36, 2.0, 0.18, 0x334155, wx, 2.4, -10.64);
      addBox(scene, ww, 1.68, 0.2, 0x7dd3fc, wx, 2.4, -10.61, { emissive: 0x38bdf8, roughness: 0.2 });
    });

    // Center Company Signboard
    addBox(scene, 9.6, 1.5, 0.24, 0x0f172a, -0.6, 2.55, -10.62);
    addBox(scene, 9.2, 1.2, 0.26, 0x1e293b, -0.6, 2.55, -10.58, { emissive: 0x1e3a8a });

    // Entrance Glass SMS Door on Left Wall
    addBox(scene, 0.38, 2.8, 2.8, 0x334155, -16.82, 1.45, -5.8);
    addBox(scene, 0.4, 2.45, 2.35, 0x38bdf8, -16.8, 1.45, -5.8, { opacity: 0.55, emissive: 0x0284c7 });

    // Desk & Furniture Builders
    const addDeskUnit = (
      x: number,
      z: number,
      w: number,
      d: number,
      monitorHex: number,
      facing: 'front' | 'back' = 'front'
    ) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      addBox(g, w, 0.16, d, 0x8b5a2b, 0, 1.08, 0, { roughness: 0.45 });
      addBox(g, w - 0.24, 0.88, 0.12, 0x5c3a1d, 0, 0.54, facing === 'front' ? d / 2 - 0.14 : -d / 2 + 0.14);
      addBox(g, 0.14, 1.02, d - 0.18, 0x334155, -w / 2 + 0.14, 0.52, 0);
      addBox(g, 0.14, 1.02, d - 0.18, 0x334155, w / 2 - 0.14, 0.52, 0);
      // Monitor
      addBox(g, 0.16, 0.34, 0.16, 0x1e293b, 0, 1.28, 0);
      addBox(g, 1.2, 0.72, 0.1, 0x0f172a, 0, 1.62, 0);
      addBox(g, 1.06, 0.58, 0.12, monitorHex, 0, 1.62, facing === 'front' ? -0.02 : 0.02, { emissive: monitorHex });
      scene.add(g);
    };

    const addOfficeChair = (x: number, z: number, color: number, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rotY;
      addBox(g, 1.0, 0.15, 1.0, color, 0, 0.68, 0);
      addBox(g, 1.0, 1.0, 0.15, color, 0, 1.2, -0.42);
      addBox(g, 0.18, 0.62, 0.18, 0x1e293b, 0, 0.34, 0);
      addBox(g, 0.92, 0.1, 0.92, 0x0f172a, 0, 0.09, 0);
      scene.add(g);
    };

    const addPlant = (x: number, z: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.36, 0.8, 8),
        new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.8, flatShading: true })
      );
      pot.position.y = 0.42;
      pot.castShadow = true;
      g.add(pot);
      const b1 = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.75, 0),
        new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.75, flatShading: true })
      );
      b1.position.set(0, 1.3, 0);
      b1.castShadow = true;
      g.add(b1);
      const b2 = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.52, 0),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.7, flatShading: true })
      );
      b2.position.set(0.2, 1.75, -0.12);
      g.add(b2);
      scene.add(g);
    };

    // === ZONE 1 (BACK-LEFT): SECURITY DESK (DWIGHT BEHIND HIS DESK) ===
    addBox(scene, 7.6, 0.05, 6.2, 0x334155, -12.0, 0.09, -6.2, { opacity: 0.24, castShadow: false });
    addDeskUnit(-12.0, -5.2, 3.6, 1.5, 0x22c55e, 'front');
    addOfficeChair(-12.0, -7.25, 0x78350f, 0);
    // Iconic Red Stapler in Yellow Jell-O!
    addBox(scene, 0.5, 0.36, 0.46, 0xfacc15, -10.65, 1.34, -5.15, { opacity: 0.75, roughness: 0.2 });
    addBox(scene, 0.24, 0.12, 0.16, 0xdc2626, -10.65, 1.32, -5.15);
    // Security Beacon
    const beaconMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 0.42, 8),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.65, flatShading: true })
    );
    beaconMesh.position.set(-13.45, 1.38, -5.05);
    scene.add(beaconMesh);
    const beaconLight = new THREE.PointLight(0x22c55e, 1.6, 9);
    beaconLight.position.set(-13.45, 2.0, -5.05);
    scene.add(beaconLight);
    beaconRef.current = { light: beaconLight, mesh: beaconMesh, timer: 0, color: 0x22c55e };

    // === ZONE 2 (FRONT-LEFT): RECEPTION DESK (PAM BEHIND DESK) ===
    addBox(scene, 7.6, 0.05, 6.8, 0x0284c7, -12.0, 0.09, 4.8, { opacity: 0.14, castShadow: false });
    addDeskUnit(-12.0, 3.5, 4.2, 1.45, 0xf472b6, 'back');
    addBox(scene, 4.3, 0.38, 0.2, 0xf8fafc, -12.0, 1.34, 2.86); // white reception riser
    addBox(scene, 0.4, 0.46, 0.4, 0xf472b6, -10.4, 1.38, 3.5); // candy jar
    addOfficeChair(-12.0, 5.55, 0xbe185d, Math.PI);
    addPlant(-15.4, 9.2);

    // === ZONE 3 (BACK-CENTER): VERIFICATION WING + NEON DB CABINETS ===
    addBox(scene, 12.0, 0.05, 6.2, 0x4f46e5, -1.0, 0.09, -6.2, { opacity: 0.12, castShadow: false });
    // Widely spaced Neon DB & Calendar Cabinets
    addBox(scene, 2.2, 2.2, 1.0, 0x0284c7, -4.6, 1.15, -9.85, { flatShading: true });
    addBox(scene, 2.2, 2.2, 1.0, 0x7c3aed, -1.0, 1.15, -9.85, { flatShading: true });
    addBox(scene, 2.2, 2.2, 1.0, 0xe11d48, 2.6, 1.15, -9.85, { flatShading: true });
    // Brand QA & Msg QA Desks (6 full units apart!)
    addDeskUnit(-4.2, -5.0, 2.8, 1.35, 0x22d3ee, 'front');
    addOfficeChair(-4.2, -6.85, 0x0e7490, 0);
    addDeskUnit(1.8, -5.0, 2.8, 1.35, 0xf59e0b, 'front');
    addOfficeChair(1.8, -6.85, 0xb45309, 0);
    // Watercooler in corridor
    addBox(scene, 0.8, 1.28, 0.8, 0xf1f5f9, 6.2, 0.68, -9.6);
    const jug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.34, 0.72, 10),
      new THREE.MeshStandardMaterial({ color: 0x7dd3fc, opacity: 0.78, transparent: true, roughness: 0.15 })
    );
    jug.position.set(6.2, 1.68, -9.6);
    scene.add(jug);

    // === ZONE 4 (FRONT-CENTER): SPACIOUS GLASS CONFERENCE ROOM (4-AI JURY) ===
    addBox(scene, 11.4, 0.06, 9.6, 0x334155, -1.0, 0.09, 4.2, { opacity: 0.22, castShadow: false });
    // Glass walls
    addBox(scene, 11.4, 2.5, 0.14, 0x94a3b8, -1.0, 1.3, -0.6, { opacity: 0.22, roughness: 0.1, castShadow: false });
    addBox(scene, 0.14, 2.5, 9.6, 0x94a3b8, 4.7, 1.3, 4.2, { opacity: 0.22, roughness: 0.1, castShadow: false });
    addBox(scene, 11.4, 0.14, 0.18, 0x334155, -1.0, 2.56, -0.6);
    addBox(scene, 0.18, 0.14, 9.6, 0x334155, 4.7, 2.56, 4.2);
    // Grand Mahogany Conference Table (6.8 x 3.4)
    addBox(scene, 6.8, 0.2, 3.4, 0x7c2d12, -1.0, 1.08, 4.2, { roughness: 0.38 });
    addBox(scene, 5.2, 0.98, 1.8, 0x451a03, -1.0, 0.52, 4.2);
    // 4 Laptops widely separated
    [
      [-3.4, 3.1],
      [1.4, 3.1],
      [-3.4, 5.3],
      [1.4, 5.3],
    ].forEach(([lx, lz]) => {
      addBox(scene, 0.8, 0.06, 0.52, 0xe2e8f0, lx, 1.22, lz);
      addBox(scene, 0.76, 0.42, 0.05, 0x38bdf8, lx, 1.44, lz + (lz < 4.2 ? 0.22 : -0.22), { emissive: 0x0ea5e9 });
    });
    // Center Glowing Holographic Folder Prop
    const tableFolder = addBox(scene, 1.1, 0.18, 0.82, 0xfbbf24, -1.0, 1.28, 4.2, { emissive: 0xfbbf24 });
    tableFolder.visible = false;
    tableFolderRef.current = tableFolder;
    // 4 Widely Spaced Jury Chairs
    addOfficeChair(-3.4, 1.55, 0xb84319, 0);
    addOfficeChair(1.4, 1.55, 0x1d4ed8, 0);
    addOfficeChair(-3.4, 6.85, 0x475569, Math.PI);
    addOfficeChair(1.4, 6.85, 0x15803d, Math.PI);

    // === ZONE 4B (MIDDLE-RIGHT): SLEEPING EXECUTIVE MANAGER AI LOUNGE ===
    addBox(scene, 3.4, 0.06, 3.4, 0xfbbf24, 7.6, 0.09, 0.6, { opacity: 0.24, castShadow: false });
    addBox(scene, 1.65, 0.56, 1.5, 0x78350f, 7.6, 0.36, 0.6, { roughness: 0.45 });
    addBox(scene, 1.65, 1.15, 0.34, 0x92400e, 7.6, 1.0, -0.08, { roughness: 0.45 });
    addBox(scene, 0.3, 0.56, 1.5, 0x451a03, 6.72, 0.66, 0.6);
    addBox(scene, 0.3, 0.56, 1.5, 0x451a03, 8.48, 0.66, 0.6);

    // === ZONE 5 (BACK-RIGHT): BOSS CORNER OFFICE (MICHAEL) ===
    addBox(scene, 7.8, 0.06, 7.2, 0x7f1d1d, 12.3, 0.09, -6.2, { roughness: 0.9, castShadow: false });
    addBox(scene, 0.14, 2.7, 7.6, 0x94a3b8, 8.3, 1.4, -6.4, { opacity: 0.24, castShadow: false });
    addBox(scene, 8.2, 2.7, 0.14, 0x94a3b8, 12.4, 1.4, -2.6, { opacity: 0.24, castShadow: false });
    addDeskUnit(12.4, -5.0, 3.8, 1.6, 0xfbbf24, 'front');
    addOfficeChair(12.4, -7.05, 0x0f172a, 0);
    // World's Best Boss Mug!
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.34, 10),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    mug.position.set(13.85, 1.32, -4.9);
    scene.add(mug);
    addPlant(15.4, -9.2);

    // === ZONE 6 (FRONT-RIGHT): DISPATCH DOCK + 3D SMS EXPRESS TRUCK ===
    addBox(scene, 8.2, 0.08, 6.0, 0x334155, 12.4, 0.09, 6.6, { roughness: 0.9, castShadow: false });
    for (let sx = 8.8; sx <= 15.8; sx += 1.15) {
      addBox(scene, 0.55, 0.09, 0.28, 0xfacc15, sx, 0.1, 3.85, { castShadow: false });
    }
    const truckGroup = new THREE.Group();
    truckGroup.position.set(12.4, 0, 6.6);
    addBox(truckGroup, 3.5, 2.05, 1.95, 0xf8fafc, -0.5, 1.44, 0, { roughness: 0.35 });
    addBox(truckGroup, 3.54, 0.38, 1.98, 0x0ea5e9, -0.5, 0.8, 0);
    addBox(truckGroup, 1.5, 1.5, 1.85, 0x0284c7, 1.98, 1.18, 0, { roughness: 0.35 });
    addBox(truckGroup, 0.34, 0.68, 1.58, 0xbae6fd, 2.6, 1.48, 0, { emissive: 0x7dd3fc });
    addBox(truckGroup, 0.12, 0.24, 0.28, 0xfef08a, 2.75, 0.8, 0.6, { emissive: 0xfacc15 });
    addBox(truckGroup, 0.12, 0.24, 0.28, 0xfef08a, 2.75, 0.8, -0.6, { emissive: 0xfacc15 });
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12);
    wheelGeo.rotateX(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    [
      [-1.4, 0.95],
      [-1.4, -0.95],
      [1.8, 0.95],
      [1.8, -0.95],
    ].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.44, wz);
      w.castShadow = true;
      truckGroup.add(w);
    });
    const truckPapers = addBox(truckGroup, 0.72, 0.72, 0.92, 0x38bdf8, -2.55, 1.05, 0, { emissive: 0x38bdf8 });
    truckPapers.visible = false;
    scene.add(truckGroup);
    truckRef.current = { group: truckGroup, papers: truckPapers, state: 'parked', timer: 0 };

    // =========================================================================
    // BUILD AGENTES DOBLES-STYLE LOW-POLY GEOMETRIC AI AVATARS!
    // (Faceted geometric heads + glowing visors + metallic neck + cozy knit sweaters + chest nameplate)
    // =========================================================================
    const clickableRoots: Array<{ key: string; root: THREE.Object3D }> = [];

    const createAvatar = (cfg: {
      key: string;
      label: string;
      accentHex: string;
      style: AvatarStyle;
      x: number;
      z: number;
      rotY: number;
      sweater: number;
      pants: number;
      tie?: number;
      sleeping?: boolean;
      bobOffset: number;
    }): Agent3D => {
      const g = new THREE.Group();
      g.position.set(cfg.x, 0, cfg.z);
      g.rotation.y = cfg.rotY;
      g.userData = { entityKey: cfg.key };

      const flatMat = (color: number, roughness = 0.65, metalness = 0.08) =>
        new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });

      const glowMat = (color: number, intensity = 1.15) =>
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: intensity,
          roughness: 0.2,
        });

      // Legs + dark shoes
      const leftLeg = addBox(g, 0.3, 0.76, 0.3, cfg.pants, -0.19, 0.42, 0, { flatShading: true });
      const rightLeg = addBox(g, 0.3, 0.76, 0.3, cfg.pants, 0.19, 0.42, 0, { flatShading: true });
      addBox(g, 0.32, 0.14, 0.42, 0x0f172a, -0.19, 0.08, 0.05);
      addBox(g, 0.32, 0.14, 0.42, 0x0f172a, 0.19, 0.08, 0.05);

      // Cozy Sweater / Coat Torso (slightly rounded faceted silhouette)
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.96, 8), flatMat(cfg.sweater, 0.85));
      torso.position.set(0, 1.24, 0);
      torso.scale.set(1.05, 1, 0.72);
      torso.castShadow = true;
      torso.receiveShadow = true;
      g.add(torso);

      // Ribbed collar / lapel & tie
      addBox(g, 0.46, 0.16, 0.4, cfg.style === 'manager_spire' || cfg.style === 'human_boss' ? 0xf8fafc : cfg.sweater, 0, 1.72, 0.02, {
        flatShading: true,
      });
      if (cfg.tie) {
        addBox(g, 0.12, 0.62, 0.08, cfg.tie, 0, 1.32, 0.34);
      }

      // Iconic Agentes Dobles Dark Chest Nameplate!
      addBox(g, 0.56, 0.22, 0.06, 0x0f172a, 0, 1.34, 0.35, { roughness: 0.4 });
      addBox(g, 0.44, 0.06, 0.07, 0xf8fafc, 0, 1.34, 0.36, { emissive: 0xe2e8f0, emissiveIntensity: 0.35, castShadow: false });

      // Articulated Sweater Arms + White/Metallic Robot Hands
      const makeArm = (side: -1 | 1) => {
        const armGrp = new THREE.Group();
        armGrp.position.set(side * 0.56, 1.56, 0);
        const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.66, 7), flatMat(cfg.sweater, 0.85));
        sleeve.position.y = -0.32;
        sleeve.castShadow = true;
        armGrp.add(sleeve);
        const hand = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.13, 0),
          flatMat(cfg.style === 'human_boss' ? 0xf4c9a8 : 0xe2e8f0, 0.4, 0.2)
        );
        hand.position.y = -0.7;
        armGrp.add(hand);
        g.add(armGrp);
        return armGrp;
      };
      const leftArm = makeArm(-1);
      const rightArm = makeArm(1);

      // Metallic Robot Neck Joint (for all AI bots!)
      if (cfg.style !== 'human_boss') {
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8), flatMat(0x334155, 0.35, 0.7));
        neck.position.set(0, 1.84, 0);
        g.add(neck);
      } else {
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.22, 8), flatMat(0xf4c9a8, 0.7));
        neck.position.set(0, 1.82, 0);
        g.add(neck);
      }

      // === DISTINCTIVE HEAD PER AI (Agentes Dobles Style!) ===
      const headGroup = new THREE.Group();
      headGroup.position.set(0, 2.28, 0);
      g.add(headGroup);

      let visorMat: THREE.MeshStandardMaterial | undefined;

      switch (cfg.style) {
        case 'claude_orb': {
          // Terracotta faceted icosahedron + wide glowing cream visor + white ear-pods!
          const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 1), flatMat(0xd95f2b, 0.55));
          orb.castShadow = true;
          headGroup.add(orb);
          visorMat = glowMat(0xfff1dc, 1.1);
          const visor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.16), visorMat);
          visor.position.set(0, 0.02, 0.37);
          headGroup.add(visor);
          // Ear pods
          const earL = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 8), flatMat(0xf1f5f9, 0.4));
          earL.rotation.z = Math.PI / 2;
          earL.position.set(-0.46, 0, 0);
          headGroup.add(earL);
          const earR = earL.clone();
          earR.position.x = 0.46;
          headGroup.add(earR);
          break;
        }

        case 'gemini_crystal': {
          // Iconic Royal Blue Pointed Crystal Bipyramid + Two Vertical Glowing Eyes (| |)!
          const topCone = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.78, 4), flatMat(0x2563eb, 0.35, 0.25));
          topCone.position.y = 0.24;
          topCone.rotation.y = Math.PI / 4;
          topCone.castShadow = true;
          headGroup.add(topCone);
          const botCone = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.36, 4), flatMat(0x1d4ed8, 0.35, 0.25));
          botCone.position.y = -0.33;
          botCone.rotation.x = Math.PI;
          botCone.rotation.y = Math.PI / 4;
          botCone.castShadow = true;
          headGroup.add(botCone);
          visorMat = glowMat(0xe0f2fe, 1.4);
          const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.08), visorMat);
          eyeL.position.set(-0.11, -0.06, 0.33);
          headGroup.add(eyeL);
          const eyeR = eyeL.clone();
          eyeR.position.x = 0.11;
          headGroup.add(eyeR);
          break;
        }

        case 'gpt_poly': {
          // Matte Silver-Gray Faceted Octagonal Polyhedron + Horizontal Glowing White Visor Slit!
          const poly = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), flatMat(0xd1d5db, 0.45, 0.18));
          poly.scale.set(0.95, 1.05, 0.92);
          poly.castShadow = true;
          headGroup.add(poly);
          visorMat = glowMat(0xffffff, 1.3);
          const slit = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.14), visorMat);
          slit.position.set(0, -0.02, 0.36);
          headGroup.add(slit);
          break;
        }

        case 'deepseek_cube': {
          // Vibrant Emerald-Green Faceted Box Head + Vertical Top Antenna + Glowing White Visor!
          const cube = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.66, 0.66), flatMat(0x22c55e, 0.45, 0.15));
          cube.castShadow = true;
          headGroup.add(cube);
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.32, 6), flatMat(0x16a34a, 0.4));
          stem.position.y = 0.48;
          headGroup.add(stem);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), glowMat(0x86efac, 1.2));
          tip.position.y = 0.66;
          headGroup.add(tip);
          visorMat = glowMat(0xf0fdf4, 1.3);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.1), visorMat);
          bar.position.set(0, 0.02, 0.32);
          headGroup.add(bar);
          break;
        }

        case 'manager_spire': {
          // Dramatic Center Commander Silhouette (Obsidian Tall Diamond Spire + Glowing Vertical Gold/Amber Visor!)
          const topSpire = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.96, 4), flatMat(0x18181b, 0.25, 0.45));
          topSpire.position.y = 0.34;
          topSpire.rotation.y = Math.PI / 4;
          topSpire.castShadow = true;
          headGroup.add(topSpire);
          const botSpire = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.42, 4), flatMat(0x09090b, 0.25, 0.45));
          botSpire.position.y = -0.35;
          botSpire.rotation.x = Math.PI;
          botSpire.rotation.y = Math.PI / 4;
          botSpire.castShadow = true;
          headGroup.add(botSpire);
          visorMat = glowMat(0xfbbf24, cfg.sleeping ? 0.25 : 1.8);
          const vSlit = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.44, 0.12), visorMat);
          vSlit.position.set(0, 0.02, 0.34);
          headGroup.add(vSlit);
          break;
        }

        case 'pam_grid': {
          // Pastel Rose-Pink Faceted Cube Head (Qwen-inspired!) with Glowing 3x3 Pixel Grid + Reception Headset!
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.68, 0.64), flatMat(0xec4899, 0.45));
          head.castShadow = true;
          headGroup.add(head);
          visorMat = glowMat(0xfdf2f8, 1.25);
          for (let gx = -1; gx <= 1; gx++) {
            for (let gy = -1; gy <= 1; gy++) {
              const dot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.08), visorMat);
              dot.position.set(gx * 0.16, gy * 0.15, 0.32);
              headGroup.add(dot);
            }
          }
          // Cute reception mic boom
          const mic = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.26), flatMat(0x1e293b, 0.4));
          mic.position.set(-0.4, -0.08, 0.14);
          headGroup.add(mic);
          break;
        }

        case 'meta_visor': {
          // Sleek Teal-Cyan Octagonal Head + Wide Glowing Cyan Visor!
          const head = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.4, 0.66, 8), flatMat(0x06b6d4, 0.4));
          head.castShadow = true;
          headGroup.add(head);
          visorMat = glowMat(0xcffafe, 1.3);
          const v = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.14), visorMat);
          v.position.set(0, 0.02, 0.34);
          headGroup.add(v);
          break;
        }

        case 'kimi_dome': {
          // Warm Golden-Amber Faceted Dome Head + Glowing Smile/Visor!
          const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.44, 1), flatMat(0xf59e0b, 0.45));
          head.castShadow = true;
          headGroup.add(head);
          visorMat = glowMat(0xfef3c7, 1.25);
          const v = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.14), visorMat);
          v.position.set(0, -0.02, 0.36);
          headGroup.add(v);
          break;
        }

        case 'dwight_tactical': {
          // Tactical Security Officer Faceted Hex Head + Glowing Scanner Visor + Rim Cap!
          const head = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.4, 0.68, 6), flatMat(0xca8a04, 0.45, 0.2));
          head.castShadow = true;
          headGroup.add(head);
          const visorBand = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.2), flatMat(0x0f172a, 0.2, 0.6));
          visorBand.position.set(0, 0.04, 0.28);
          headGroup.add(visorBand);
          visorMat = glowMat(0xfef08a, 1.4);
          const scanner = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.09, 0.1), visorMat);
          scanner.position.set(0, 0.04, 0.36);
          headGroup.add(scanner);
          break;
        }

        case 'human_boss': {
          // Stylized Low-Poly Human Executive Boss (Michael) so he contrasts cleanly with the AI bots!
          const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), flatMat(0xf4c9a8, 0.7));
          head.castShadow = true;
          headGroup.add(head);
          const hair = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.26, 0.74), flatMat(0x111827, 0.8));
          hair.position.set(0, 0.3, -0.04);
          headGroup.add(hair);
          addBox(headGroup, 0.1, 0.1, 0.06, 0x0f172a, -0.15, 0.04, 0.38, { castShadow: false });
          addBox(headGroup, 0.1, 0.1, 0.06, 0x0f172a, 0.15, 0.04, 0.38, { castShadow: false });
          break;
        }
      }

      // Carried Folder Prop
      const folderMesh = addBox(g, 0.52, 0.36, 0.12, 0x38bdf8, 0.64, 1.15, 0.42, { emissive: 0x38bdf8 });
      folderMesh.visible = false;

      scene.add(g);
      clickableRoots.push({ key: cfg.key, root: g });

      return {
        key: cfg.key,
        label: cfg.label,
        accentHex: cfg.accentHex,
        group: g,
        headGroup,
        visorMat,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        folderMesh,
        homePos: new THREE.Vector3(cfg.x, 0, cfg.z),
        baseRotY: cfg.rotY,
        waypoints: [],
        workingTimer: 0,
        sleeping: Boolean(cfg.sleeping),
        bubble: '',
        bubbleColor: cfg.accentHex,
        bubbleTimer: 0,
        bobOffset: cfg.bobOffset,
      };
    };

    // Widely spaced positions across our 34 x 22 3D floor — ZERO crowding!
    agentsRef.current = {
      dwight: createAvatar({
        key: 'dwight',
        label: 'DWIGHT (SEC)',
        accentHex: '#facc15',
        style: 'dwight_tactical',
        x: -12.0,
        z: -7.1, // Seated BEHIND his security desk with wide clearance!
        rotY: 0,
        sweater: 0xca8a04,
        pants: 0x3f2e17,
        tie: 0x451a03,
        bobOffset: 0,
      }),
      pam: createAvatar({
        key: 'pam',
        label: 'PAM (CRM)',
        accentHex: '#f472b6',
        style: 'pam_grid',
        x: -12.0,
        z: 5.4, // Seated BEHIND reception desk!
        rotY: Math.PI,
        sweater: 0xdb2777,
        pants: 0x831843,
        bobOffset: 1.1,
      }),
      brand_ver: createAvatar({
        key: 'brand_ver',
        label: 'BRAND QA',
        accentHex: '#22d3ee',
        style: 'meta_visor',
        x: -4.2,
        z: -6.7,
        rotY: 0,
        sweater: 0x0e7490,
        pants: 0x164e63,
        bobOffset: 2.0,
      }),
      msg_ver: createAvatar({
        key: 'msg_ver',
        label: 'MSG QA',
        accentHex: '#fbbf24',
        style: 'kimi_dome',
        x: 1.8,
        z: -6.7,
        rotY: 0,
        sweater: 0xd97706,
        pants: 0x78350f,
        bobOffset: 2.7,
      }),
      claude: createAvatar({
        key: 'claude',
        label: 'CLAUDE SONNET',
        accentHex: '#f97316',
        style: 'claude_orb',
        x: -3.4,
        z: 1.65,
        rotY: 0,
        sweater: 0xb84319,
        pants: 0x431407,
        bobOffset: 3.4,
      }),
      gemini: createAvatar({
        key: 'gemini',
        label: 'GEMINI',
        accentHex: '#3b82f6',
        style: 'gemini_crystal',
        x: 1.4,
        z: 1.65,
        rotY: 0,
        sweater: 0x1d4ed8,
        pants: 0x172554,
        bobOffset: 4.1,
      }),
      gpt: createAvatar({
        key: 'gpt',
        label: 'GPT',
        accentHex: '#e2e8f0',
        style: 'gpt_poly',
        x: -3.4,
        z: 6.75,
        rotY: Math.PI,
        sweater: 0x94a3b8,
        pants: 0x334155,
        bobOffset: 4.9,
      }),
      deepseek: createAvatar({
        key: 'deepseek',
        label: 'DEEPSEEK',
        accentHex: '#22c55e',
        style: 'deepseek_cube',
        x: 1.4,
        z: 6.75,
        rotY: Math.PI,
        sweater: 0x15803d,
        pants: 0x14532d,
        bobOffset: 5.5,
      }),
      manager: createAvatar({
        key: 'manager',
        label: 'GPT-5 MGR',
        accentHex: '#fbbf24',
        style: 'manager_spire',
        x: 7.6,
        z: 0.6,
        rotY: -0.5,
        sweater: 0xb47b3b, // Executive camel trench coat!
        pants: 0x18181b,
        tie: 0xdc2626,
        sleeping: true,
        bobOffset: 6.1,
      }),
      michael: createAvatar({
        key: 'michael',
        label: 'BOSS (HUMAN)',
        accentHex: '#ef4444',
        style: 'human_boss',
        x: 12.4,
        z: -6.9,
        rotY: 0,
        sweater: 0x1e293b,
        pants: 0x0f172a,
        tie: 0xef4444,
        bobOffset: 6.8,
      }),
    };

    // === BANDIT THE 3D GINGER CAT (Wanders wide open corridors!) ===
    const catGroup = new THREE.Group();
    catGroup.position.set(-7.6, 0, -1.6);
    addBox(catGroup, 0.72, 0.4, 0.4, 0xf97316, 0, 0.3, 0, { flatShading: true });
    addBox(catGroup, 0.42, 0.38, 0.38, 0xfb923c, 0.42, 0.48, 0, { flatShading: true });
    addBox(catGroup, 0.11, 0.16, 0.11, 0xea580c, 0.46, 0.72, -0.11);
    addBox(catGroup, 0.11, 0.16, 0.11, 0xea580c, 0.46, 0.72, 0.11);
    const catTail = addBox(catGroup, 0.46, 0.11, 0.11, 0xea580c, -0.5, 0.46, 0);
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
        0.42,
        Math.min(1.2, cameraStateRef.current.targetPolar - dy * 0.005)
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
        22,
        Math.min(48, cameraStateRef.current.targetDistance + e.deltaY * 0.02)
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
          title: 'DWIGHT — Security Officer AI',
          role: '4-Layer Threat Shield + VIP Triage',
          model: 'Magic Bytes + EICAR + URLhaus + Prompt-Injection Shield',
          desc: 'Sits behind his Security Desk guarding the SMS door. Auto-replies with a malicious-content warning on threats, enforces CRM blocklists, and wakes the Sleeping GPT-5 Manager on VIP deals!',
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
          title: 'GPT-5 MANAGER — Sleeping Executive AI',
          role: 'High-Tier VIP & Split-Jury Supervisor',
          model: models?.manager || 'openai/gpt-5',
          desc: 'Naps in his leather recliner to save compute until Dwight detects a VIP / High-Importance message — then wakes up and walks to the table to audit all 4 jurors!',
        },
        michael: {
          key: 'michael',
          title: 'REGIONAL BOSS — Human-in-the-Loop',
          role: 'Executive Approval, Edit, Rewrite & No-Reply Order',
          model: 'Human Executive Authority',
          desc: 'Approves, edits, asks Pam to rewrite, blocks bad senders, or dismisses with a 1-click "Do Not Reply" order.',
        },
        bandit: {
          key: 'bandit',
          title: 'BANDIT — Office Mascot Cat',
          role: 'Chief Morale Officer',
          model: '100% Pure Ginger Tabby',
          desc: 'Patrols the 3D corridors, hisses at security threats, and celebrates every SMS truck dispatch.',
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
        ag.bubbleColor = ag.sleeping ? '#fbbf24' : ag.accentHex;
        ag.bubbleTimer = 110;
      } else if (key === 'bandit') {
        catRef.current.bubble = 'PRRR! 🐱';
        catRef.current.bubbleTimer = 110;
      }
      setInspected(profiles[key] || null);
    };

    // Ambient lively office banter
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
        a.bubbleColor = a.sleeping ? '#93c5fd' : a.accentHex;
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
          bLight.intensity = 1.4 + pulse * 3.0;
          const mat = bMesh.material as THREE.MeshStandardMaterial;
          mat.color.setHex(b.color);
          mat.emissive.setHex(b.color);
          mat.emissiveIntensity = 0.6 + pulse * 1.4;
        } else {
          bLight.color.setHex(0x22c55e);
          bLight.intensity = 0.9;
          const mat = bMesh.material as THREE.MeshStandardMaterial;
          mat.color.setHex(0x22c55e);
          mat.emissive.setHex(0x22c55e);
          mat.emissiveIntensity = 0.45;
        }
      }

      if (tableFolderRef.current?.visible) {
        tableFolderRef.current.rotation.y += 0.04;
        tableFolderRef.current.position.y = 1.32 + Math.sin(frame * 0.12) * 0.09;
      }

      // Update 3D Delivery Truck
      const tr = truckRef.current;
      if (tr.group) {
        if (tr.state === 'loading') {
          tr.timer--;
          if (tr.timer <= 0) tr.state = 'driving_out';
        } else if (tr.state === 'driving_out') {
          tr.group.position.x += 0.2;
          tr.group.position.y = Math.abs(Math.sin(frame * 0.5)) * 0.05;
          if (tr.group.position.x > 24) {
            tr.state = 'returning';
            if (tr.papers) tr.papers.visible = false;
          }
        } else if (tr.state === 'returning') {
          tr.group.position.x -= 0.14;
          tr.group.position.y = Math.abs(Math.sin(frame * 0.4)) * 0.04;
          if (tr.group.position.x <= 12.4) {
            tr.group.position.x = 12.4;
            tr.group.position.y = 0;
            tr.state = 'parked';
          }
        }
      }

      // Update Bandit the 3D Cat (wide corridor patrol)
      const cat = catRef.current;
      if (cat.group && cat.tail) {
        const dist = cat.group.position.distanceTo(cat.target);
        if (dist > 0.18) {
          const dir = cat.target.clone().sub(cat.group.position).normalize();
          cat.group.position.addScaledVector(dir, 0.036);
          cat.group.rotation.y = Math.atan2(-dir.z, dir.x);
          cat.group.position.y = Math.abs(Math.sin(frame * 0.25)) * 0.06;
        } else {
          cat.group.position.y = 0;
          cat.pauseTimer--;
          if (cat.pauseTimer <= 0) {
            const spots = [
              new THREE.Vector3(-7.8, 0, -2.0),
              new THREE.Vector3(-7.8, 0, 5.2),
              new THREE.Vector3(-1.2, 0, -2.4),
              new THREE.Vector3(6.2, 0, -2.4),
              new THREE.Vector3(6.4, 0, 6.2),
            ];
            cat.target.copy(spots[Math.floor(Math.random() * spots.length)]);
            cat.pauseTimer = 140 + Math.floor(Math.random() * 140);
          }
        }
        cat.tail.rotation.z = Math.sin(frame * 0.16) * 0.42;
        if (cat.bubbleTimer > 0) cat.bubbleTimer--;
      }

      // Update all 10 3D Characters
      for (const a of Object.values(agentsRef.current)) {
        let walking = false;
        if (a.waypoints.length > 0) {
          const next = a.waypoints[0];
          const dist = a.group.position.distanceTo(next);
          if (dist > 0.22) {
            walking = true;
            const dir = next.clone().sub(a.group.position).normalize();
            a.group.position.addScaledVector(dir, 0.14);
            a.group.rotation.y = Math.atan2(dir.x, dir.z);
          } else {
            a.group.position.copy(next);
            a.waypoints.shift();
            if (a.waypoints.length === 0) {
              a.group.rotation.y = a.baseRotY;
              if (a.group.position.distanceTo(a.homePos) < 0.35) {
                a.folderMesh.visible = false;
              }
            }
          }
        }

        if (a.workingTimer > 0) a.workingTimer--;
        if (a.bubbleTimer > 0) a.bubbleTimer--;

        // Visor glow intensifies when speaking/working, dims when sleeping!
        if (a.visorMat) {
          a.visorMat.emissiveIntensity = a.sleeping
            ? 0.22
            : a.workingTimer > 0 || a.bubbleTimer > 0
              ? 1.65 + Math.sin(frame * 0.25) * 0.35
              : 1.05;
        }

        if (walking) {
          const stride = Math.sin(frame * 0.36) * 0.48;
          a.leftLeg.rotation.x = stride;
          a.rightLeg.rotation.x = -stride;
          a.leftArm.rotation.x = -stride * 0.65;
          a.rightArm.rotation.x = stride * 0.65;
          a.group.position.y = Math.abs(Math.sin(frame * 0.36)) * 0.09;
          a.group.rotation.x = 0;
          a.headGroup.rotation.x = 0;
        } else {
          a.leftLeg.rotation.x = 0;
          a.rightLeg.rotation.x = 0;
          a.leftArm.rotation.x = a.workingTimer > 0 ? -0.45 + Math.sin(frame * 0.35) * 0.12 : 0;
          a.rightArm.rotation.x = a.workingTimer > 0 ? -0.45 - Math.sin(frame * 0.35) * 0.12 : 0;
          a.group.position.y =
            a.workingTimer > 0
              ? Math.abs(Math.sin(frame * 0.3 + a.bobOffset)) * 0.06
              : Math.sin(frame * 0.05 + a.bobOffset) * 0.025;
          a.group.rotation.x = a.sleeping ? -0.34 : 0;
          a.headGroup.rotation.x = a.sleeping ? 0.24 + Math.sin(frame * 0.05) * 0.08 : 0;
          a.headGroup.rotation.y =
            a.workingTimer > 0 ? Math.sin(frame * 0.12 + a.bobOffset) * 0.18 : 0;
        }
      }

      renderer.render(scene, camera);

      // Project 3D positions -> Anti-Overlap HTML floating labels & bubbles
      if (frame % 3 === 0) {
        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        const nextTags: ProjectedTag[] = [];

        for (const a of Object.values(agentsRef.current)) {
          projVec.set(a.group.position.x, a.group.position.y + 3.05, a.group.position.z);
          projVec.project(camera);
          nextTags.push({
            key: a.key,
            label: a.label,
            accentHex: a.accentHex,
            x: (projVec.x * 0.5 + 0.5) * w,
            y: (-projVec.y * 0.5 + 0.5) * h,
            sleeping: a.sleeping && a.waypoints.length === 0,
            bubble: a.bubbleTimer > 0 ? a.bubble : '',
            bubbleColor: a.bubbleColor,
            visible: projVec.z < 1,
          });
        }

        if (cat.group) {
          projVec.set(cat.group.position.x, cat.group.position.y + 1.15, cat.group.position.z);
          projVec.project(camera);
          nextTags.push({
            key: 'bandit',
            label: 'BANDIT 🐱',
            accentHex: '#fb923c',
            x: (projVec.x * 0.5 + 0.5) * w,
            y: (-projVec.y * 0.5 + 0.5) * h,
            sleeping: false,
            bubble: cat.bubbleTimer > 0 ? cat.bubble : '',
            bubbleColor: '#fb923c',
            visible: projVec.z < 1,
          });
        }

        // Gentle 2D anti-overlap pass so labels NEVER collide even at steep orbit angles!
        for (let pass = 0; pass < 3; pass++) {
          for (let i = 0; i < nextTags.length; i++) {
            for (let j = i + 1; j < nextTags.length; j++) {
              const a = nextTags[i];
              const bTag = nextTags[j];
              if (!a.visible || !bTag.visible) continue;
              const dx = bTag.x - a.x;
              const dy = bTag.y - a.y;
              if (Math.abs(dx) < 62 && Math.abs(dy) < 20) {
                const push = (20 - Math.abs(dy)) * 0.52;
                if (dy >= 0) {
                  a.y -= push;
                  bTag.y += push;
                } else {
                  a.y += push;
                  bTag.y -= push;
                }
              }
            }
          }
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
    cameraStateRef.current.targetAzimuth = 0.48;
    cameraStateRef.current.targetPolar = 0.88;
    cameraStateRef.current.targetDistance = 35.5;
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
    'Drag to orbit the 3D office! Click Pam to open the Customer Registry (CRM), click any AI bot to inspect their model, or launch Live Multi-Client Test above.';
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

      {/* 3D Viewport + Anti-Overlap Floating Labels */}
      <div className="w-full flex-1 min-h-0 relative bg-[#0b1120] overflow-hidden select-none">
        {webglError ? (
          <div className="h-full flex items-center justify-center text-slate-400 text-xs p-6 text-center">
            WebGL 3D is disabled in this browser — the AI pipeline, CRM, and Boss approval queue still work at 100%.
          </div>
        ) : (
          <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        )}

        {/* Projected Labels & Speech Bubbles */}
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
                  <div
                    style={{ borderLeftColor: t.accentHex }}
                    className="px-1.5 py-0.5 rounded bg-slate-950/85 backdrop-blur-sm border border-slate-700/70 border-l-[3px] text-[8.5px] font-mono font-bold text-slate-100 whitespace-nowrap shadow"
                  >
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
