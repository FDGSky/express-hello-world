import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw, Users } from 'lucide-react';
import type { ApprovalTicket, OfficeEvent, Organization, SystemStatus } from '../../shared/types.js';
import { playOfficeSfx } from '../sfx.js';

export interface Office3DCanvasProps {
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
  | 'human_classic';

interface Agent3D {
  key: string;
  label: string;
  accentHex: string;
  headY: number;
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
  bubbleSeq: number;
  bobOffset: number;
}

interface ProjectedTag {
  key: string;
  label: string;
  accentHex: string;
  x: number;
  y: number;
  origX: number;
  origY: number;
  sleeping: boolean;
  bubble: string;
  bubbleColor: string;
  bubbleSeq: number;
  visible: boolean;
}

const AMBIENT_QUIPS: Record<string, string[]> = {
  dwight: [
    'Bears. Beets. Firewalls.',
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
  claude: ['Brand voice: razor sharp.', 'Zero unapproved claims.', 'Claude Sonnet 4.5 online.'],
  gemini: ['Checking chat history...', 'EST slots verified.', 'Multilingual context: ON.'],
  gpt: ['Keeping SMS warm & crisp.', 'GPT-4.1 Mini auditing tone!'],
  deepseek: ['No cross-business leaks!', 'Discount caps locked.', 'Policy shield active.'],
  manager: ['Zzz... wake me for VIPs.', 'Zzz... saving GPT-5 tokens...', 'Zzz... $500K+ only...'],
  michael: ['World’s Best Boss.', 'Coffee is hot. Ready!', 'Approve, Edit, or No Reply!'],
  bandit: ['Purrr... 🐱', 'Meow! ♥', '*knocks pen off desk*'],
};

function computeCameraDefaults(aspect: number): { distance: number; polar: number; lookY: number } {
  const vFovRad = (38 * Math.PI) / 180;
  const halfTanV = Math.tan(vFovRad / 2);
  const halfTanH = halfTanV * Math.max(0.62, aspect);
  if (aspect < 0.95) {
    // Portrait mobile (375x812): steeper overhead angle & tighter framing to eliminate dead top void
    return {
      distance: Math.max(35, Math.min(46, 15.6 / halfTanH)),
      polar: 0.64,
      lookY: -0.35,
    };
  }
  if (aspect < 1.12) {
    // Square / Tablet portrait (768x1024): balanced framing so all 10 agents + truck stay crisp inside
    return {
      distance: Math.max(36, Math.min(46, 16.4 / halfTanH)),
      polar: 0.74,
      lookY: 0.1,
    };
  }
  const neededForWidth = 17.0 / halfTanH;
  const neededForDepth = 12.0 / halfTanV;
  return {
    distance: Math.max(32, Math.min(50, Math.max(neededForWidth, neededForDepth))),
    polar: 0.82,
    lookY: 0.45,
  };
}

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
  const lastTicketCodeRef = useRef<string | null>(null);
  const playbackQueueRef = useRef<OfficeEvent[]>([]);
  const isPlayingRef = useRef(false);
  const activeOrgRef = useRef(activeOrg);
  const activeModelsRef = useRef(activeModels);
  const soundEnabledRef = useRef(soundEnabled);
  const pendingBossRef = useRef(pendingBossCount);
  const onOpenCustomerRegistryRef = useRef(onOpenCustomerRegistry);
  const bubbleSeqRef = useRef(0);
  const inspectEntityRef = useRef<(key: string) => void>(() => {});

  const agentsRef = useRef<Record<string, Agent3D>>({});
  const catRef = useRef<{
    group: THREE.Group | null;
    tail: THREE.Mesh | null;
    target: THREE.Vector3;
    pauseTimer: number;
    bubble: string;
    bubbleTimer: number;
    bubbleSeq: number;
  }>({
    group: null,
    tail: null,
    target: new THREE.Vector3(-6.8, 0, -1.2),
    pauseTimer: 80,
    bubble: '',
    bubbleTimer: 0,
    bubbleSeq: 0,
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

  const cameraStateRef = useRef({
    azimuth: 0.16,
    polar: 0.82,
    distance: 42,
    lookY: 0.45,
    targetAzimuth: 0.16,
    targetPolar: 0.82,
    targetDistance: 42,
    targetLookY: 0.45,
    userZoomed: false,
    dragging: false,
    lastX: 0,
    lastY: 0,
    dragMoved: 0,
  });

  useEffect(() => {
    activeOrgRef.current = activeOrg;
  }, [activeOrg]);

  useEffect(() => {
    activeModelsRef.current = activeModels;
  }, [activeModels]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    pendingBossRef.current = pendingBossCount;
  }, [pendingBossCount]);

  useEffect(() => {
    onOpenCustomerRegistryRef.current = onOpenCustomerRegistry;
  }, [onOpenCustomerRegistry]);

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
      }, 1300);
    };
    pump();
  }, [eventQueue]);

  // Choreography triggers across the balanced 30 x 20 3D studio
  useEffect(() => {
    if (!currentEvent) return;
    const ag = agentsRef.current;
    if (!ag.dwight) return;

    const folderHex = currentEvent.orgSlug === 'cleaning' ? 0x38bdf8 : 0xa78bfa;
    const sfx = (name: Parameters<typeof playOfficeSfx>[0]) => {
      if (soundEnabledRef.current) playOfficeSfx(name);
    };

    // Clear stale bubbles from previous tickets immediately when a new ticket starts!
    const isNewTicket = currentEvent.ticketCode !== lastTicketCodeRef.current;
    if (isNewTicket || currentEvent.stage === 'incoming_sms' || currentEvent.stage === 'security_scanning') {
      lastTicketCodeRef.current = currentEvent.ticketCode;
      for (const a of Object.values(ag)) {
        if (a.key !== 'dwight') {
          a.bubble = '';
          a.bubbleTimer = 0;
          a.workingTimer = 0;
        }
      }
      catRef.current.bubble = '';
      catRef.current.bubbleTimer = 0;
      if (tableFolderRef.current) tableFolderRef.current.visible = false;
    }

    const setBubble = (key: string, text: string, color: string, duration = 165) => {
      if (!ag[key]) return;
      ag[key].bubble = text;
      ag[key].bubbleColor = color;
      ag[key].bubbleTimer = duration;
      ag[key].bubbleSeq = ++bubbleSeqRef.current;
    };

    const setCatBubble = (text: string, duration = 120) => {
      catRef.current.bubble = text;
      catRef.current.bubbleTimer = duration;
      catRef.current.bubbleSeq = ++bubbleSeqRef.current;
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
      truckRef.current.timer = 42;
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
        walk('dwight', [[-13.4, -5.2], [ag.dwight.homePos.x, ag.dwight.homePos.z]], folderHex);
        setBubble('dwight', 'HALT! GRABBING SMS!', '#facc15', 150);
        break;

      case 'security_scanning':
        sfx('scan');
        beaconRef.current.color = 0x38bdf8;
        beaconRef.current.timer = 135;
        ag.dwight.workingTimer = 100;
        setBubble('dwight', 'FALSE! SCANNING PAYLOAD', '#38bdf8', 150);
        break;

      case 'security_blocked':
        sfx('alarm');
        beaconRef.current.color = 0xef4444;
        beaconRef.current.timer = 200;
        for (const k of ['claude', 'gemini', 'gpt', 'deepseek', 'manager', 'michael']) {
          if (ag[k]) ag[k].bubbleTimer = 0;
        }
        setBubble('dwight', 'THREAT NEUTRALIZED! 🚨', '#ef4444', 195);
        setCatBubble('HISS! 😾', 120);
        break;

      case 'security_passed':
        beaconRef.current.color = 0x22c55e;
        beaconRef.current.timer = 85;
        setBubble('dwight', 'CLEAR! HANDING TO PAM', '#4ade80', 135);
        walk(
          'dwight',
          [[-7.6, -4.0], [-7.6, 3.2], [ag.dwight.homePos.x, ag.dwight.homePos.z]],
          folderHex
        );
        break;

      case 'manager_waking':
        sfx('boss_bell');
        beaconRef.current.color = 0xfbbf24;
        beaconRef.current.timer = 175;
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 150;
        setBubble('dwight', 'CODE GOLD! WAKE GPT-5!', '#fbbf24', 145);
        setBubble('manager', 'AWAKE! VIP ALERT! ⚡', '#fbbf24', 175);
        break;

      case 'agent_drafting':
        ag.pam.workingTimer = 115;
        ag.brand_ver.workingTimer = 105;
        ag.msg_ver.workingTimer = 105;
        walk(
          'pam',
          [[-7.4, 3.2], [-7.4, -2.8], [-3.8, -2.8], [ag.pam.homePos.x, ag.pam.homePos.z]],
          folderHex
        );
        setBubble('pam', 'DB + CAL → DRAFTING!', '#f472b6', 145);
        setBubble('brand_ver', 'BRAND + LANG QA ✓', '#38bdf8', 130);
        break;

      case 'jury_deliberating':
        sfx('jury');
        if (tableFolderRef.current) {
          (tableFolderRef.current.material as THREE.MeshStandardMaterial).color.setHex(folderHex);
          tableFolderRef.current.visible = true;
        }
        walk(
          'brand_ver',
          [[-6.4, -2.8], [-6.4, 3.6], [-4.2, 3.6], [ag.brand_ver.homePos.x, ag.brand_ver.homePos.z]],
          folderHex
        );
        ag.claude.workingTimer = 150;
        ag.gemini.workingTimer = 150;
        ag.gpt.workingTimer = 150;
        ag.deepseek.workingTimer = 150;
        setBubble('claude', '1. BRAND VOICE?', '#f97316', 120);
        setTimeout(() => setBubble('gemini', '2. CONTEXT & CAL?', '#3b82f6', 120), 260);
        setTimeout(() => setBubble('gpt', '3. SALES TONE?', '#e2e8f0', 120), 540);
        setTimeout(() => setBubble('deepseek', '4. POLICY RISK?', '#22c55e', 120), 820);
        break;

      case 'manager_overseeing':
        sfx('jury');
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 165;
        walk(
          'manager',
          [[4.2, 3.6], [4.2, 1.6], [ag.manager.homePos.x, ag.manager.homePos.z]],
          0xfbbf24
        );
        setBubble('manager', 'GPT-5: AUDITING ALL 4!', '#fbbf24', 180);
        break;

      case 'jury_rewrite':
        sfx('scan');
        setBubble('michael', 'MAKE IT PUNCHIER!', '#f43f5e', 145);
        setBubble('pam', 'POLISHING DRAFT!', '#f472b6', 145);
        break;

      case 'boss_pending':
        sfx('boss_bell');
        if (tableFolderRef.current) tableFolderRef.current.visible = false;
        walk(
          'claude',
          [[-6.4, 3.6], [-6.4, -1.4], [6.6, -3.4], [-6.4, -1.4], [ag.claude.homePos.x, ag.claude.homePos.z]],
          folderHex
        );
        ag.michael.workingTimer = 125;
        if (currentEvent.jurorVotes && currentEvent.jurorVotes.length > 0) {
          const topFlag =
            currentEvent.jurorVotes.find((v) => v.vote !== 'approve') || currentEvent.jurorVotes[0];
          setBubble(
            topFlag.jurorId,
            `${topFlag.overallScore}% ${topFlag.vote === 'approve' ? '✓' : '⚠'}`,
            topFlag.vote === 'approve' ? '#4ade80' : '#fbbf24',
            150
          );
        }
        setBubble('michael', 'BOSS REVIEWING!', '#fbbf24', 195);
        setTimeout(() => {
          if (ag.manager) ag.manager.sleeping = true;
        }, 2600);
        break;

      case 'auto_sent':
        sfx('approve_truck');
        if (tableFolderRef.current) tableFolderRef.current.visible = false;
        setTimeout(() => {
          if (ag.manager) ag.manager.sleeping = true;
        }, 2200);
        if (currentEvent.jurorVotes && currentEvent.jurorVotes.length > 0) {
          const avg = Math.round(
            currentEvent.jurorVotes.reduce((s, v) => s + v.overallScore, 0) / currentEvent.jurorVotes.length
          );
          setBubble('claude', `JURY ${avg}% ✓ SHIP!`, '#4ade80', 145);
        }
        walk('claude', [[4.8, 5.8], [8.2, 5.8], [ag.claude.homePos.x, ag.claude.homePos.z]], folderHex);
        triggerTruck(folderHex);
        setCatBubble('PURR ♥', 120);
        break;

      case 'boss_approved':
        sfx('approve_truck');
        walk(
          'michael',
          [[6.6, -3.0], [6.6, 5.2], [8.4, 5.8], [6.6, -3.0], [ag.michael.homePos.x, ag.michael.homePos.z]],
          0x22c55e
        );
        setBubble('michael', 'APPROVED! SHIP IT! 🚚', '#4ade80', 170);
        triggerTruck(folderHex);
        setCatBubble('MEOW! ♥', 120);
        break;

      case 'boss_rejected':
        sfx('reject');
        setBubble('michael', 'NO! GOD! PLEASE NO! ✕', '#ef4444', 180);
        break;

      case 'boss_no_reply':
        sfx('click');
        setBubble('michael', 'IGNORED! ZERO REPLY 🔇', '#94a3b8', 180);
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
    scene.fog = new THREE.FogExp2(0x0b1120, 0.0075);

    const camera = new THREE.PerspectiveCamera(38, 1.35, 0.5, 180);
    const lookTarget = new THREE.Vector3(0, 0.45, 0.2);

    const updateCamera = () => {
      const c = cameraStateRef.current;
      c.azimuth += (c.targetAzimuth - c.azimuth) * 0.14;
      c.polar += (c.targetPolar - c.polar) * 0.14;
      c.distance += (c.targetDistance - c.distance) * 0.14;
      c.lookY += (c.targetLookY - c.lookY) * 0.14;
      lookTarget.y = c.lookY;
      camera.position.set(
        lookTarget.x + c.distance * Math.sin(c.polar) * Math.sin(c.azimuth),
        lookTarget.y + c.distance * Math.cos(c.polar),
        lookTarget.z + c.distance * Math.sin(c.polar) * Math.cos(c.azimuth)
      );
      camera.lookAt(lookTarget);
    };

    // Lighting
    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 0.96);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.45);
    sun.position.set(16, 26, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    sun.shadow.camera.left = -20;
    sun.shadow.camera.right = 20;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -16;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.5);
    rimLight.position.set(-16, 12, -12);
    scene.add(rimLight);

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

    // 1. BALANCED 30 x 20 DIORAMA FLOOR — spacious corridors AND fits 100% in frame!
    addBox(scene, 30.8, 0.7, 20.8, 0x1e293b, 0, -0.42, 0, { roughness: 0.9, castShadow: false });
    addBox(scene, 30.0, 0.14, 20.0, 0xd8cdb8, 0, 0, 0, { roughness: 0.85, castShadow: false });

    const gridHelper = new THREE.GridHelper(29.6, 28, 0xc0b39b, 0xcbc0aa);
    gridHelper.position.y = 0.08;
    gridHelper.scale.z = 19.6 / 29.6;
    scene.add(gridHelper);

    // Architectural walls
    addBox(scene, 30.0, 3.8, 0.32, 0xede6d8, 0, 1.9, -9.85, { roughness: 0.8 });
    addBox(scene, 30.0, 0.32, 0.38, 0x785536, 0, 0.22, -9.78);
    addBox(scene, 0.32, 3.8, 20.0, 0xe5ddcd, -14.85, 1.9, 0, { roughness: 0.8 });

    // Windows + Signboard + SMS Door
    [-10.6, 10.6].forEach((wx) => {
      const ww = wx > 0 ? 6.4 : 5.0;
      addBox(scene, ww + 0.34, 1.9, 0.18, 0x334155, wx, 2.3, -9.64);
      addBox(scene, ww, 1.58, 0.2, 0x7dd3fc, wx, 2.3, -9.61, { emissive: 0x38bdf8, roughness: 0.2 });
    });
    addBox(scene, 8.6, 1.4, 0.24, 0x0f172a, -0.4, 2.45, -9.62);
    addBox(scene, 8.2, 1.12, 0.26, 0x1e293b, -0.4, 2.45, -9.58, { emissive: 0x1e3a8a });
    addBox(scene, 0.36, 2.7, 2.6, 0x334155, -14.82, 1.4, -5.2);
    addBox(scene, 0.38, 2.35, 2.2, 0x38bdf8, -14.8, 1.4, -5.2, { opacity: 0.55, emissive: 0x0284c7 });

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
      addBox(g, 0.16, 0.34, 0.16, 0x1e293b, 0, 1.28, 0);
      addBox(g, 1.15, 0.68, 0.1, 0x0f172a, 0, 1.6, 0);
      addBox(g, 1.0, 0.54, 0.12, monitorHex, 0, 1.6, facing === 'front' ? -0.02 : 0.02, { emissive: monitorHex });
      scene.add(g);
    };

    const addOfficeChair = (x: number, z: number, color: number, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rotY;
      addBox(g, 0.96, 0.14, 0.96, color, 0, 0.68, 0);
      addBox(g, 0.96, 0.96, 0.14, color, 0, 1.18, -0.4);
      addBox(g, 0.16, 0.6, 0.16, 0x1e293b, 0, 0.34, 0);
      addBox(g, 0.88, 0.1, 0.88, 0x0f172a, 0, 0.09, 0);
      scene.add(g);
    };

    const addPlant = (x: number, z: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.34, 0.76, 8),
        new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.8, flatShading: true })
      );
      pot.position.y = 0.4;
      pot.castShadow = true;
      g.add(pot);
      const b1 = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.7, 0),
        new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.75, flatShading: true })
      );
      b1.position.set(0, 1.24, 0);
      b1.castShadow = true;
      g.add(b1);
      const b2 = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.48, 0),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.7, flatShading: true })
      );
      b2.position.set(0.18, 1.66, -0.1);
      g.add(b2);
      scene.add(g);
    };

    // === ZONE 1 (BACK-LEFT): SECURITY DESK (DWIGHT BEHIND HIS DESK) ===
    addBox(scene, 6.8, 0.05, 5.8, 0x334155, -10.6, 0.09, -5.6, { opacity: 0.24, castShadow: false });
    addDeskUnit(-10.6, -4.6, 3.4, 1.45, 0x22c55e, 'front');
    addOfficeChair(-10.6, -6.55, 0x78350f, 0);
    addBox(scene, 0.48, 0.34, 0.44, 0xfacc15, -9.35, 1.32, -4.55, { opacity: 0.75, roughness: 0.2 });
    addBox(scene, 0.22, 0.12, 0.15, 0xdc2626, -9.35, 1.3, -4.55);
    const beaconMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.26, 0.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.65, flatShading: true })
    );
    beaconMesh.position.set(-11.95, 1.36, -4.45);
    scene.add(beaconMesh);
    const beaconLight = new THREE.PointLight(0x22c55e, 1.6, 9);
    beaconLight.position.set(-11.95, 1.95, -4.45);
    scene.add(beaconLight);
    beaconRef.current = { light: beaconLight, mesh: beaconMesh, timer: 0, color: 0x22c55e };

    // === ZONE 2 (FRONT-LEFT): RECEPTION DESK (PAM BEHIND DESK) ===
    addBox(scene, 6.8, 0.05, 6.2, 0x0284c7, -10.6, 0.09, 4.4, { opacity: 0.14, castShadow: false });
    addDeskUnit(-10.6, 3.2, 3.8, 1.4, 0xf472b6, 'back');
    addBox(scene, 3.9, 0.36, 0.2, 0xf8fafc, -10.6, 1.32, 2.58);
    addBox(scene, 0.38, 0.44, 0.38, 0xf472b6, -9.1, 1.36, 3.2);
    addOfficeChair(-10.6, 5.15, 0xbe185d, Math.PI);
    addPlant(-13.6, 8.2);

    // === ZONE 3 (BACK-CENTER): VERIFICATION WING + NEON DB CABINETS ===
    addBox(scene, 10.6, 0.05, 5.8, 0x4f46e5, -0.8, 0.09, -5.6, { opacity: 0.12, castShadow: false });
    addBox(scene, 2.0, 2.1, 0.95, 0x0284c7, -4.0, 1.1, -8.9, { flatShading: true });
    addBox(scene, 2.0, 2.1, 0.95, 0x7c3aed, -0.8, 1.1, -8.9, { flatShading: true });
    addBox(scene, 2.0, 2.1, 0.95, 0xe11d48, 2.4, 1.1, -8.9, { flatShading: true });
    addDeskUnit(-3.6, -4.5, 2.6, 1.3, 0x38bdf8, 'front');
    addOfficeChair(-3.6, -6.25, 0x0e7490, 0);
    addDeskUnit(1.8, -4.5, 2.6, 1.3, 0xf59e0b, 'front');
    addOfficeChair(1.8, -6.25, 0xb45309, 0);
    addBox(scene, 0.76, 1.24, 0.76, 0xf1f5f9, 5.4, 0.66, -8.7);
    const jug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.32, 0.68, 10),
      new THREE.MeshStandardMaterial({ color: 0x7dd3fc, opacity: 0.78, transparent: true, roughness: 0.15 })
    );
    jug.position.set(5.4, 1.62, -8.7);
    scene.add(jug);

    // === ZONE 4 (FRONT-CENTER): SPACIOUS GLASS CONFERENCE ROOM (4-AI JURY) ===
    addBox(scene, 10.2, 0.06, 8.6, 0x334155, -0.8, 0.09, 3.8, { opacity: 0.22, castShadow: false });
    addBox(scene, 10.2, 2.4, 0.12, 0x94a3b8, -0.8, 1.25, -0.5, { opacity: 0.22, roughness: 0.1, castShadow: false });
    addBox(scene, 0.12, 2.4, 8.6, 0x94a3b8, 4.3, 1.25, 3.8, { opacity: 0.22, roughness: 0.1, castShadow: false });
    addBox(scene, 10.2, 0.14, 0.16, 0x334155, -0.8, 2.46, -0.5);
    addBox(scene, 0.16, 0.14, 8.6, 0x334155, 4.3, 2.46, 3.8);
    // Mahogany Conference Table
    addBox(scene, 6.2, 0.2, 3.0, 0x7c2d12, -0.8, 1.08, 3.8, { roughness: 0.38 });
    addBox(scene, 4.8, 0.98, 1.6, 0x451a03, -0.8, 0.52, 3.8);
    [
      [-3.0, 2.85],
      [1.4, 2.85],
      [-3.0, 4.75],
      [1.4, 4.75],
    ].forEach(([lx, lz]) => {
      addBox(scene, 0.76, 0.06, 0.48, 0xe2e8f0, lx, 1.22, lz);
      addBox(scene, 0.72, 0.4, 0.05, 0x38bdf8, lx, 1.42, lz + (lz < 3.8 ? 0.2 : -0.2), { emissive: 0x0ea5e9 });
    });
    const tableFolder = addBox(scene, 1.0, 0.16, 0.76, 0xfbbf24, -0.8, 1.28, 3.8, { emissive: 0xfbbf24 });
    tableFolder.visible = false;
    tableFolderRef.current = tableFolder;
    addOfficeChair(-3.0, 1.4, 0xb84319, 0);
    addOfficeChair(1.4, 1.4, 0x1d4ed8, 0);
    addOfficeChair(-3.0, 6.2, 0x475569, Math.PI);
    addOfficeChair(1.4, 6.2, 0x15803d, Math.PI);

    // === ZONE 4B (MIDDLE-RIGHT): SLEEPING GPT-5 MANAGER LOUNGE ===
    addBox(scene, 3.1, 0.06, 3.1, 0xfbbf24, 6.9, 0.09, 0.6, { opacity: 0.24, castShadow: false });
    addBox(scene, 1.55, 0.54, 1.45, 0x78350f, 6.9, 0.35, 0.6, { roughness: 0.45 });
    addBox(scene, 1.55, 1.1, 0.32, 0x92400e, 6.9, 0.96, -0.06, { roughness: 0.45 });
    addBox(scene, 0.28, 0.54, 1.45, 0x451a03, 6.06, 0.64, 0.6);
    addBox(scene, 0.28, 0.54, 1.45, 0x451a03, 7.74, 0.64, 0.6);

    // === ZONE 5 (BACK-RIGHT): BOSS CORNER OFFICE (MICHAEL) ===
    addBox(scene, 7.0, 0.06, 6.6, 0x7f1d1d, 10.8, 0.09, -5.6, { roughness: 0.9, castShadow: false });
    addBox(scene, 0.14, 2.6, 6.8, 0x94a3b8, 7.3, 1.35, -5.8, { opacity: 0.24, castShadow: false });
    addBox(scene, 7.2, 2.6, 0.14, 0x94a3b8, 10.9, 1.35, -2.4, { opacity: 0.24, castShadow: false });
    addDeskUnit(10.8, -4.5, 3.5, 1.5, 0xfbbf24, 'front');
    addOfficeChair(10.8, -6.35, 0x0f172a, 0);
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.32, 10),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    mug.position.set(12.15, 1.3, -4.4);
    scene.add(mug);
    addPlant(13.6, -8.3);

    // === ZONE 6 (FRONT-RIGHT): DISPATCH DOCK + 3D SMS EXPRESS TRUCK ===
    addBox(scene, 7.4, 0.08, 5.4, 0x334155, 10.8, 0.09, 5.9, { roughness: 0.9, castShadow: false });
    for (let sx = 7.6; sx <= 13.8; sx += 1.1) {
      addBox(scene, 0.52, 0.09, 0.26, 0xfacc15, sx, 0.1, 3.45, { castShadow: false });
    }
    const truckGroup = new THREE.Group();
    truckGroup.position.set(10.8, 0, 5.9);
    addBox(truckGroup, 3.2, 1.9, 1.85, 0xf8fafc, -0.45, 1.36, 0, { roughness: 0.35 });
    addBox(truckGroup, 3.24, 0.36, 1.88, 0x0ea5e9, -0.45, 0.76, 0);
    addBox(truckGroup, 1.4, 1.4, 1.75, 0x0284c7, 1.8, 1.12, 0, { roughness: 0.35 });
    addBox(truckGroup, 0.32, 0.62, 1.5, 0xbae6fd, 2.38, 1.4, 0, { emissive: 0x7dd3fc });
    addBox(truckGroup, 0.1, 0.22, 0.26, 0xfef08a, 2.52, 0.76, 0.55, { emissive: 0xfacc15 });
    addBox(truckGroup, 0.1, 0.22, 0.26, 0xfef08a, 2.52, 0.76, -0.55, { emissive: 0xfacc15 });
    const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.28, 12);
    wheelGeo.rotateX(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    [
      [-1.3, 0.9],
      [-1.3, -0.9],
      [1.65, 0.9],
      [1.65, -0.9],
    ].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.42, wz);
      w.castShadow = true;
      truckGroup.add(w);
    });
    const truckPapers = addBox(truckGroup, 0.68, 0.68, 0.88, 0x38bdf8, -2.35, 1.0, 0, { emissive: 0x38bdf8 });
    truckPapers.visible = false;
    scene.add(truckGroup);
    truckRef.current = { group: truckGroup, papers: truckPapers, state: 'parked', timer: 0 };

    // === BUILD CHARACTERS (Classic human figurines for staff; Agentes Dobles style for 5 central AIs) ===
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
      shirt?: number;
      tie?: number;
      skin?: number;
      hair?: number;
      glasses?: boolean;
      headset?: boolean;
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

      const isHuman = cfg.style === 'human_classic';

      const leftLeg = addBox(g, 0.3, 0.76, 0.3, cfg.pants, -0.19, 0.42, 0, { flatShading: !isHuman });
      const rightLeg = addBox(g, 0.3, 0.76, 0.3, cfg.pants, 0.19, 0.42, 0, { flatShading: !isHuman });
      addBox(g, 0.32, 0.14, 0.42, 0x0f172a, -0.19, 0.08, 0.05);
      addBox(g, 0.32, 0.14, 0.42, 0x0f172a, 0.19, 0.08, 0.05);

      let leftArm: THREE.Group;
      let rightArm: THREE.Group;
      const headGroup = new THREE.Group();
      let visorMat: THREE.MeshStandardMaterial | undefined;

      if (isHuman) {
        addBox(g, 0.92, 0.96, 0.52, cfg.sweater, 0, 1.24, 0, { roughness: 0.55 });
        if (cfg.shirt) addBox(g, 0.3, 0.9, 0.55, cfg.shirt, 0, 1.24, 0.02);
        if (cfg.tie) addBox(g, 0.13, 0.68, 0.58, cfg.tie, 0, 1.2, 0.04);

        const makeHumanArm = (side: -1 | 1) => {
          const armGrp = new THREE.Group();
          armGrp.position.set(side * 0.58, 1.56, 0);
          addBox(armGrp, 0.24, 0.66, 0.28, cfg.sweater, 0, -0.32, 0, { roughness: 0.55 });
          addBox(armGrp, 0.2, 0.18, 0.22, cfg.skin ?? 0xf4c9a8, 0, -0.7, 0, { roughness: 0.65 });
          g.add(armGrp);
          return armGrp;
        };
        leftArm = makeHumanArm(-1);
        rightArm = makeHumanArm(1);

        headGroup.position.set(0, 2.12, 0);
        g.add(headGroup);

        addBox(headGroup, 0.76, 0.74, 0.72, cfg.skin ?? 0xf4c9a8, 0, 0, 0, { roughness: 0.6 });
        addBox(headGroup, 0.82, 0.26, 0.78, cfg.hair ?? 0x111827, 0, 0.38, -0.02, { roughness: 0.8 });
        addBox(headGroup, 0.11, 0.11, 0.06, 0x0f172a, -0.17, 0.05, 0.36, { castShadow: false });
        addBox(headGroup, 0.11, 0.11, 0.06, 0x0f172a, 0.17, 0.05, 0.36, { castShadow: false });
        if (cfg.glasses) {
          addBox(headGroup, 0.62, 0.16, 0.08, 0x334155, 0, 0.05, 0.39, { opacity: 0.68, castShadow: false });
        }
        if (cfg.headset) {
          addBox(headGroup, 0.1, 0.3, 0.24, 0x1e293b, -0.42, -0.02, 0.1);
          addBox(headGroup, 0.22, 0.06, 0.06, 0x0f172a, -0.26, -0.14, 0.36);
        }
      } else {
        const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.96, 8), flatMat(cfg.sweater, 0.85));
        torso.position.set(0, 1.24, 0);
        torso.scale.set(1.05, 1, 0.72);
        torso.castShadow = true;
        torso.receiveShadow = true;
        g.add(torso);

        addBox(g, 0.46, 0.16, 0.4, cfg.style === 'manager_spire' ? 0xf8fafc : cfg.sweater, 0, 1.72, 0.02, {
          flatShading: true,
        });
        if (cfg.tie) addBox(g, 0.12, 0.62, 0.08, cfg.tie, 0, 1.32, 0.34);

        addBox(g, 0.56, 0.22, 0.06, 0x0f172a, 0, 1.34, 0.35, { roughness: 0.4 });
        addBox(g, 0.44, 0.06, 0.07, 0xf8fafc, 0, 1.34, 0.36, {
          emissive: 0xe2e8f0,
          emissiveIntensity: 0.35,
          castShadow: false,
        });

        const makeBotArm = (side: -1 | 1) => {
          const armGrp = new THREE.Group();
          armGrp.position.set(side * 0.56, 1.56, 0);
          const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.66, 7), flatMat(cfg.sweater, 0.85));
          sleeve.position.y = -0.32;
          sleeve.castShadow = true;
          armGrp.add(sleeve);
          const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), flatMat(0xe2e8f0, 0.4, 0.2));
          hand.position.y = -0.7;
          armGrp.add(hand);
          g.add(armGrp);
          return armGrp;
        };
        leftArm = makeBotArm(-1);
        rightArm = makeBotArm(1);

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8), flatMat(0x334155, 0.35, 0.7));
        neck.position.set(0, 1.84, 0);
        g.add(neck);

        headGroup.position.set(0, 2.28, 0);
        g.add(headGroup);

        switch (cfg.style) {
          case 'claude_orb': {
            const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 1), flatMat(0xd95f2b, 0.55));
            orb.castShadow = true;
            headGroup.add(orb);
            visorMat = glowMat(0xfff1dc, 1.1);
            const visor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.16), visorMat);
            visor.position.set(0, 0.02, 0.37);
            headGroup.add(visor);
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
        }
      }

      const folderMesh = addBox(g, 0.5, 0.34, 0.12, 0x38bdf8, 0.62, 1.15, 0.42, { emissive: 0x38bdf8 });
      folderMesh.visible = false;

      scene.add(g);
      clickableRoots.push({ key: cfg.key, root: g });

      const headY =
        cfg.style === 'human_classic' ? 2.68 : cfg.style === 'manager_spire' ? 3.05 : 2.8;

      return {
        key: cfg.key,
        label: cfg.label,
        accentHex: cfg.accentHex,
        headY,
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
        bubbleSeq: 0,
        bobOffset: cfg.bobOffset,
      };
    };

    agentsRef.current = {
      dwight: createAvatar({
        key: 'dwight',
        label: 'DWIGHT (SEC)',
        accentHex: '#facc15',
        style: 'human_classic',
        x: -10.6,
        z: -6.4,
        rotY: 0,
        sweater: 0xeab308,
        pants: 0x1e293b,
        tie: 0x713f12,
        skin: 0xf7cfa9,
        hair: 0x6b4423,
        glasses: true,
        bobOffset: 0,
      }),
      pam: createAvatar({
        key: 'pam',
        label: 'PAM (CRM)',
        accentHex: '#f472b6',
        style: 'human_classic',
        x: -10.6,
        z: 5.0,
        rotY: Math.PI,
        sweater: 0xec4899,
        shirt: 0xf9a8d4,
        pants: 0x1e293b,
        skin: 0xfad7bc,
        hair: 0x9a4d24,
        headset: true,
        bobOffset: 1.1,
      }),
      brand_ver: createAvatar({
        key: 'brand_ver',
        label: 'BRAND QA',
        accentHex: '#38bdf8',
        style: 'human_classic',
        x: -3.6,
        z: -6.1,
        rotY: 0,
        sweater: 0x38bdf8,
        pants: 0x1e293b,
        tie: 0x0369a1,
        skin: 0xf1c29b,
        hair: 0x1e293b,
        bobOffset: 2.0,
      }),
      msg_ver: createAvatar({
        key: 'msg_ver',
        label: 'MSG QA',
        accentHex: '#f59e0b',
        style: 'human_classic',
        x: 1.8,
        z: -6.1,
        rotY: 0,
        sweater: 0xf59e0b,
        pants: 0x1e293b,
        tie: 0x92400e,
        skin: 0xd99b6c,
        hair: 0x111827,
        glasses: true,
        bobOffset: 2.7,
      }),
      claude: createAvatar({
        key: 'claude',
        label: 'CLAUDE SONNET',
        accentHex: '#f97316',
        style: 'claude_orb',
        x: -3.0,
        z: 1.45,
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
        z: 1.45,
        rotY: 0,
        sweater: 0x1d4ed8,
        pants: 0x172554,
        bobOffset: 4.1,
      }),
      gpt: createAvatar({
        key: 'gpt',
        label: 'GPT-4.1',
        accentHex: '#e2e8f0',
        style: 'gpt_poly',
        x: -3.0,
        z: 6.15,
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
        z: 6.15,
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
        x: 6.9,
        z: 0.6,
        rotY: -0.45,
        sweater: 0xb47b3b,
        pants: 0x18181b,
        tie: 0xdc2626,
        sleeping: true,
        bobOffset: 6.1,
      }),
      michael: createAvatar({
        key: 'michael',
        label: 'MICHAEL (BOSS)',
        accentHex: '#ef4444',
        style: 'human_classic',
        x: 10.8,
        z: -6.2,
        rotY: 0,
        sweater: 0x1e293b,
        shirt: 0xffffff,
        pants: 0x0f172a,
        tie: 0xef4444,
        skin: 0xf4c9a8,
        hair: 0x111827,
        bobOffset: 6.8,
      }),
    };

    // === BANDIT THE 3D GINGER CAT (Stays in the clear front-left / center corridor!) ===
    const catGroup = new THREE.Group();
    catGroup.position.set(-6.8, 0, -1.2);
    addBox(catGroup, 0.7, 0.38, 0.38, 0xf97316, 0, 0.28, 0, { flatShading: true });
    addBox(catGroup, 0.4, 0.36, 0.36, 0xfb923c, 0.4, 0.46, 0, { flatShading: true });
    addBox(catGroup, 0.1, 0.15, 0.1, 0xea580c, 0.44, 0.68, -0.1);
    addBox(catGroup, 0.1, 0.15, 0.1, 0xea580c, 0.44, 0.68, 0.1);
    const catTail = addBox(catGroup, 0.44, 0.1, 0.1, 0xea580c, -0.48, 0.44, 0);
    scene.add(catGroup);
    catRef.current.group = catGroup;
    catRef.current.tail = catTail;
    clickableRoots.push({ key: 'bandit', root: catGroup });
    clickableRoots.push({ key: 'truck', root: truckGroup });

    // === BULLETPROOF DEBOUNCED RESIZE (Fixes Tablet WebGL black screen & ResizeObserver loop error) ===
    let lastW = 0;
    let lastH = 0;
    let resizeRaf = 0;

    const applyResize = () => {
      resizeRaf = 0;
      const rect = container.getBoundingClientRect();
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (w < 20 || h < 20) return;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;

      const aspect = w / h;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);

      if (!cameraStateRef.current.userZoomed) {
        const defaults = computeCameraDefaults(aspect);
        cameraStateRef.current.distance = defaults.distance;
        cameraStateRef.current.targetDistance = defaults.distance;
        cameraStateRef.current.polar = defaults.polar;
        cameraStateRef.current.targetPolar = defaults.polar;
        cameraStateRef.current.lookY = defaults.lookY;
        cameraStateRef.current.targetLookY = defaults.lookY;
      }
      updateCamera();
      renderer.render(scene, camera);
    };

    const scheduleResize = () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(applyResize);
    };

    applyResize();
    const ro = new ResizeObserver(scheduleResize);
    ro.observe(container);
    window.addEventListener('resize', scheduleResize);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      lastW = 0;
      lastH = 0;
      scheduleResize();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // === ENTITY INSPECTOR ===
    const handleEntityInspect = (key: string) => {
      if (soundEnabledRef.current) playOfficeSfx('click');

      // 1-Click Pam (3D figurine OR PAM (CRM) label) directly opens the Customer Registry (CRM)!
      if (key === 'pam') {
        const pamAgent = agentsRef.current.pam;
        if (pamAgent) {
          pamAgent.bubble = 'OPENING CRM! 📋';
          pamAgent.bubbleColor = pamAgent.accentHex;
          pamAgent.bubbleTimer = 110;
          pamAgent.bubbleSeq = ++bubbleSeqRef.current;
        }
        setInspected(null);
        onOpenCustomerRegistryRef.current();
        return;
      }

      const models = activeModelsRef.current;
      const profiles: Record<string, InspectedEntity> = {
        dwight: {
          key: 'dwight',
          title: 'DWIGHT — Security Officer',
          role: 'Local Threat, NSFW/Morbo & Abuse Shield + VIP Triage',
          model: 'Magic Bytes + SSRF/URL Heuristics + EICAR + Prompt-Injection & Sexual/Morbid/Abuse Shield',
          desc: 'Guards the SMS door from behind his desk. Auto-blocks malicious links/files and rejects sexual, morbid, explicit, or abusive messages before reaching Pam, enforces CRM blocklists, and wakes the Sleeping GPT-5 Manager on VIP deals.',
        },
        pam: {
          key: 'pam',
          title: 'PAM — Reception AI & Customer CRM',
          role: 'Multilingual Drafting (EN/ES/+) + Client Directory',
          model: models?.support || 'openai/gpt-4o-mini',
          desc: 'Reads Neon DB Brand Guidelines & Live EST Calendar, replies strictly in the customer’s language, and manages the Customer Registry.',
          hasCrmLink: true,
        },
        brand_ver: {
          key: 'brand_ver',
          title: 'BRAND QA — Coherence Specialist',
          role: 'Pre-Jury Brand & Isolation Gate',
          model: 'Neon DB Guidelines Check',
          desc: 'Verifies USD pricing, EST dates, and zero cross-company leaks between Cleaning & Real Estate.',
        },
        msg_ver: {
          key: 'msg_ver',
          title: 'MSG QA — Context Specialist',
          role: 'Language & Thread Continuity Gate',
          model: 'Multi-Turn Memory Check',
          desc: 'Verifies Pam answers in the customer’s exact language and remembers prior thread context.',
        },
        claude: {
          key: 'claude',
          title: 'CLAUDE SONNET 4.5 — Juror #1 (Brand Guardian)',
          role: 'Pillar 1: Brand Voice & Official Claims',
          model: models?.claude || 'anthropic/claude-sonnet-4.5',
          desc: 'Votes on all 4 concordance pillars with strict authority over brand tone, USD pricing, and zero fabricated quotes.',
        },
        gemini: {
          key: 'gemini',
          title: 'GEMINI 2.5 — Juror #2 (Context & Calendar)',
          role: 'Pillar 2: Chat Memory, Language & EST Slots',
          model: models?.gemini || 'google/gemini-2.5-flash-lite',
          desc: 'Audits Neon Calendar accuracy, MM/DD/YYYY formatting, attachments, and language match.',
        },
        gpt: {
          key: 'gpt',
          title: 'GPT-4.1 MINI — Juror #3 (Sales Tone & Clarity)',
          role: 'Pillar 3: Customer Experience & Fluency',
          model: models?.gpt || 'openai/gpt-4.1-mini',
          desc: 'Independent OpenAI auditor (separate from Pam’s gpt-4o-mini) scoring warmth, language fluency, and SMS clarity.',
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
          desc: 'Naps in his leather recliner to save compute until Dwight detects a VIP / High-Importance message — then wakes up to audit all 4 jurors.',
        },
        michael: {
          key: 'michael',
          title: 'MICHAEL — Regional Boss (Human-in-the-Loop)',
          role: 'Executive Sign-Off, Edit, Rewrite & Do Not Reply',
          model: 'Human Executive Authority',
          desc: 'Approves, edits, requests rewrites, blocks bad senders, or dismisses with a 1-click "Do Not Reply" order.',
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
          model: 'Test Mode Simulator / Twilio Ready',
          desc: 'Loads verified & approved SMS packets and drives out of the loading bay.',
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
        ag.bubbleSeq = ++bubbleSeqRef.current;
      } else if (key === 'bandit') {
        catRef.current.bubble = 'PRRR! 🐱';
        catRef.current.bubbleTimer = 110;
        catRef.current.bubbleSeq = ++bubbleSeqRef.current;
      }
      setInspected(profiles[key] || null);
    };

    inspectEntityRef.current = handleEntityInspect;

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
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        return;
      }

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
          handleEntityInspect(foundKey);
          return;
        }
      }
      setInspected(null);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraStateRef.current.userZoomed = true;
      cameraStateRef.current.targetDistance = Math.max(
        22,
        Math.min(60, cameraStateRef.current.targetDistance + e.deltaY * 0.02)
      );
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    // Ambient office banter (calm cadence — max 2 active bubbles enforced in projection)
    const banterInterval = window.setInterval(() => {
      const keys = Object.keys(AMBIENT_QUIPS);
      const pick = keys[Math.floor(Math.random() * keys.length)];
      if (pick === 'bandit') {
        if (catRef.current.bubbleTimer <= 0) {
          const list = AMBIENT_QUIPS.bandit;
          catRef.current.bubble = list[Math.floor(Math.random() * list.length)];
          catRef.current.bubbleTimer = 95;
          catRef.current.bubbleSeq = ++bubbleSeqRef.current;
        }
        return;
      }
      const a = agentsRef.current[pick];
      if (a && a.bubbleTimer <= 0 && a.waypoints.length === 0) {
        const list = AMBIENT_QUIPS[pick];
        a.bubble = list[Math.floor(Math.random() * list.length)];
        a.bubbleColor = a.sleeping ? '#93c5fd' : a.accentHex;
        a.bubbleTimer = 95;
        a.bubbleSeq = ++bubbleSeqRef.current;
      }
    }, 8500);

    // Animation loop
    let animId = 0;
    let frame = 0;
    const projVec = new THREE.Vector3();

    const animate = () => {
      frame++;
      // Recover immediately if container became visible after being hidden (tablet/mobile tab switch)
      const rect = container.getBoundingClientRect();
      if (rect.width >= 20 && rect.height >= 20 && (Math.floor(rect.width) !== lastW || Math.floor(rect.height) !== lastH)) {
        applyResize();
      }

      updateCamera();

      // Security Beacon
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
        tableFolderRef.current.position.y = 1.3 + Math.sin(frame * 0.12) * 0.08;
      }

      // Delivery Truck
      const tr = truckRef.current;
      if (tr.group) {
        if (tr.state === 'loading') {
          tr.timer--;
          if (tr.timer <= 0) tr.state = 'driving_out';
        } else if (tr.state === 'driving_out') {
          tr.group.position.x += 0.19;
          tr.group.position.y = Math.abs(Math.sin(frame * 0.5)) * 0.05;
          if (tr.group.position.x > 21) {
            tr.state = 'returning';
            if (tr.papers) tr.papers.visible = false;
          }
        } else if (tr.state === 'returning') {
          tr.group.position.x -= 0.13;
          tr.group.position.y = Math.abs(Math.sin(frame * 0.4)) * 0.04;
          if (tr.group.position.x <= 10.8) {
            tr.group.position.x = 10.8;
            tr.group.position.y = 0;
            tr.state = 'parked';
          }
        }
      }

      // Bandit the Cat (patrols clear corridor away from GPT-5 Manager & Gemini!)
      const cat = catRef.current;
      if (cat.group && cat.tail) {
        const dist = cat.group.position.distanceTo(cat.target);
        if (dist > 0.18) {
          const dir = cat.target.clone().sub(cat.group.position).normalize();
          cat.group.position.addScaledVector(dir, 0.032);
          cat.group.rotation.y = Math.atan2(-dir.z, dir.x);
          cat.group.position.y = Math.abs(Math.sin(frame * 0.25)) * 0.06;
        } else {
          cat.group.position.y = 0;
          cat.pauseTimer--;
          if (cat.pauseTimer <= 0) {
            const spots = [
              new THREE.Vector3(-7.0, 0, -1.2),
              new THREE.Vector3(-7.0, 0, 5.4),
              new THREE.Vector3(-5.8, 0, 8.2),
              new THREE.Vector3(-1.0, 0, -2.0),
              new THREE.Vector3(5.6, 0, 7.6),
            ];
            cat.target.copy(spots[Math.floor(Math.random() * spots.length)]);
            cat.pauseTimer = 150 + Math.floor(Math.random() * 140);
          }
        }
        cat.tail.rotation.z = Math.sin(frame * 0.16) * 0.42;
        if (cat.bubbleTimer > 0) cat.bubbleTimer--;
      }

      // All 10 Characters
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

      if (lastW >= 20 && lastH >= 20) {
        renderer.render(scene, camera);
      }

      // Project 3D positions -> Clickable, Bounded Anti-Overlap, Max-2-Bubble HTML Labels
      if (frame % 3 === 0 && lastW >= 20 && lastH >= 20) {
        camera.updateMatrixWorld();
        const canvasRect = renderer.domElement.getBoundingClientRect();
        const w = canvasRect.width >= 20 ? canvasRect.width : lastW;
        const h = canvasRect.height >= 20 ? canvasRect.height : lastH;
        const nextTags: ProjectedTag[] = [];

        for (const a of Object.values(agentsRef.current)) {
          projVec.set(a.group.position.x, a.group.position.y + a.headY, a.group.position.z);
          projVec.project(camera);
          const sx = (projVec.x * 0.5 + 0.5) * w;
          const sy = (-projVec.y * 0.5 + 0.5) * h;
          nextTags.push({
            key: a.key,
            label: a.label,
            accentHex: a.accentHex,
            x: sx,
            y: sy,
            origX: sx,
            origY: sy,
            sleeping: a.sleeping && a.waypoints.length === 0,
            bubble: a.bubbleTimer > 0 ? a.bubble : '',
            bubbleColor: a.bubbleColor,
            bubbleSeq: a.bubbleSeq,
            visible: projVec.z < 1,
          });
        }

        if (cat.group) {
          projVec.set(cat.group.position.x, cat.group.position.y + 0.86, cat.group.position.z);
          projVec.project(camera);
          const sx = (projVec.x * 0.5 + 0.5) * w;
          const sy = (-projVec.y * 0.5 + 0.5) * h;
          nextTags.push({
            key: 'bandit',
            label: 'BANDIT 🐱',
            accentHex: '#fb923c',
            x: sx,
            y: sy,
            origX: sx,
            origY: sy,
            sleeping: false,
            bubble: cat.bubbleTimer > 0 ? cat.bubble : '',
            bubbleColor: '#fb923c',
            bubbleSeq: cat.bubbleSeq,
            visible: projVec.z < 1,
          });
        }

        // Enforce MAX 2 simultaneous speech bubbles (prioritize the 2 most recent active speakers)
        const activeBubbleTags = nextTags
          .filter((t) => t.visible && t.bubble)
          .sort((a, b) => b.bubbleSeq - a.bubbleSeq);
        if (activeBubbleTags.length > 2) {
          const allowedKeys = new Set(activeBubbleTags.slice(0, 2).map((t) => t.key));
          for (const t of nextTags) {
            if (t.bubble && !allowedKeys.has(t.key)) {
              t.bubble = '';
            }
          }
        }

        // Gentle 3-pass 2D anti-overlap HARD-CLAMPED near each character's true head projection
        const minGapX = w < 480 ? 54 : 68;
        const minGapY = 21;
        const maxDriftX = 14;
        const maxDriftUp = 14;
        const maxDriftDown = 10;

        for (let pass = 0; pass < 3; pass++) {
          for (let i = 0; i < nextTags.length; i++) {
            for (let j = i + 1; j < nextTags.length; j++) {
              const a = nextTags[i];
              const bTag = nextTags[j];
              if (!a.visible || !bTag.visible) continue;
              const dx = bTag.x - a.x;
              const dy = bTag.y - a.y;
              const reqY = a.bubble || bTag.bubble ? 30 : minGapY;
              if (Math.abs(dx) < minGapX && Math.abs(dy) < reqY) {
                const overlapX = minGapX - Math.abs(dx);
                const overlapY = reqY - Math.abs(dy);
                if (overlapX < overlapY * 1.4 && Math.abs(dx) > 6) {
                  const pushX = overlapX * 0.35;
                  if (dx >= 0) {
                    a.x -= pushX;
                    bTag.x += pushX;
                  } else {
                    a.x += pushX;
                    bTag.x -= pushX;
                  }
                } else {
                  const pushY = overlapY * 0.42;
                  if (dy >= 0) {
                    a.y -= pushY;
                    bTag.y += pushY;
                  } else {
                    a.y += pushY;
                    bTag.y -= pushY;
                  }
                }
              }
            }
          }
          for (const t of nextTags) {
            // Never let a label drift away from its own 3D character!
            t.x = Math.max(t.origX - maxDriftX, Math.min(t.origX + maxDriftX, t.x));
            t.y = Math.max(t.origY - maxDriftUp, Math.min(t.origY + maxDriftDown, t.y));
            // Keep safely inside viewport bounds
            t.x = Math.max(42, Math.min(w - 42, t.x));
            t.y = Math.max(t.bubble ? 48 : 26, Math.min(h - 8, t.y));
          }
        }

        setTags(nextTags);
      }

      animId = requestAnimationFrame(animate);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      clearInterval(banterInterval);
      ro.disconnect();
      window.removeEventListener('resize', scheduleResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.dispose();
    };
  }, []);

  const resetCamera = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    const aspect = rect && rect.height > 20 ? rect.width / rect.height : 1.3;
    const defaults = computeCameraDefaults(aspect);
    cameraStateRef.current.userZoomed = false;
    cameraStateRef.current.targetAzimuth = 0.16;
    cameraStateRef.current.targetPolar = defaults.polar;
    cameraStateRef.current.targetDistance = defaults.distance;
    cameraStateRef.current.targetLookY = defaults.lookY;
  };

  // All KPIs strictly reflect the currently selected business!
  const scoredTickets = tickets.filter((t) => t.avgOverallScore > 0);
  const avgJuryPct = scoredTickets.length
    ? Math.round(scoredTickets.reduce((s, t) => s + t.avgOverallScore, 0) / scoredTickets.length)
    : null;
  const selfCorrected = tickets.filter((t) => t.attempts > 1).length;
  const autoSentCount = tickets.filter((t) => t.status === 'auto_sent').length;
  const autoPilotRate = tickets.length ? Math.round((autoSentCount / tickets.length) * 100) : 0;

  const speaker = currentEvent?.speaker || 'MINI OFFICE 3D HQ';
  const dialogText =
    currentEvent?.message ||
    'Drag to orbit the 3D office! Click Pam (or her label) to open the Customer Registry (CRM), click any AI bot to inspect, or run Live Multi-Client Test.';
  const pill = currentEvent?.statusPill || '3D LIVE • READY';

  return (
    <div className="flex flex-col justify-between rounded-2xl overflow-hidden office-shell bg-[#0c1220] h-full min-h-0">
      {/* Column 2 Top Bar */}
      <div className="bg-[#131d31] px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] border-b border-slate-700/70 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-300 font-bold text-[10px] shrink-0">
            2. LIVE 3D OFFICE
          </span>
          <span className="font-bold text-slate-100 truncate">{activeOrg.name}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={resetCamera}
            aria-label="Reset 3D camera view"
            title="Reset 3D camera angle"
            className="btn-press px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-semibold flex items-center gap-1 border border-slate-600/60"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" /> Reset View
          </button>
          <span className="font-mono text-[10px] text-slate-400 hidden sm:inline tabular-nums">
            Tickets: <strong className="text-white">{totalProcessed}</strong> • Blocked:{' '}
            <strong className="text-rose-400">{totalBlocked}</strong>
          </span>
        </div>
      </div>

      {/* Business-Scoped Executive KPI Strip (2x2 on 375px phone, 4-col on sm+ — single-line KPIs) */}
      <div className="bg-[#0b111d] px-3 py-1.5 border-b border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-1 text-[10px] font-mono tabular-nums shrink-0">
        <div className="text-center kpi-num">
          <span className="text-slate-400">JURY AVG </span>
          <strong className={avgJuryPct === null ? 'text-slate-400' : 'text-emerald-400'}>
            {avgJuryPct === null ? '—' : `${avgJuryPct}%`}
          </strong>
        </div>
        <div className="text-center kpi-num">
          <span className="text-slate-400">SELF-FIXED </span>
          <strong className="text-sky-400">{selfCorrected}</strong>
        </div>
        <div className="text-center kpi-num">
          <span className="text-slate-400">BLOCKED </span>
          <strong className="text-rose-400">{totalBlocked}</strong>
        </div>
        <div className="text-center kpi-num">
          <span className="text-slate-400">AUTO-PILOT </span>
          <strong className="text-amber-400">{autoPilotRate}%</strong>
        </div>
      </div>

      {/* 3D Viewport + Exact 1:1 Clickable Floating Labels (both canvas & overlay share absolute inset-0!) */}
      <div className="w-full flex-1 min-h-[220px] relative bg-[#0b1120] overflow-hidden select-none">
        {webglError ? (
          <div className="h-full flex items-center justify-center text-slate-400 text-xs p-6 text-center">
            WebGL 3D is disabled in this browser — the AI pipeline, CRM, and Boss approval queue still work at 100%.
          </div>
        ) : (
          <div ref={containerRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
        )}

        {/* Clickable Projected Labels & Speech Bubbles */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {tags.map(
            (t) =>
              t.visible && (
                <div
                  key={t.key}
                  style={{
                    transform: `translate(${Math.round(t.x)}px, ${Math.round(t.y)}px) translate(-50%, -100%)`,
                  }}
                  className="absolute top-0 left-0 flex flex-col items-center gap-0.5 will-change-transform"
                >
                  {t.bubble && (
                    <div
                      style={{ borderLeftColor: t.bubbleColor }}
                      className="px-2 py-0.5 rounded-md bg-slate-950/95 text-white text-[9.5px] font-semibold shadow-lg border border-slate-700 border-l-[3px] whitespace-nowrap max-w-[165px] truncate"
                    >
                      {t.bubble}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      inspectEntityRef.current(t.key);
                    }}
                    aria-label={t.key === 'pam' ? 'Open Customer Registry (CRM)' : `Inspect ${t.label}`}
                    title={t.key === 'pam' ? 'Click to open Customer Registry (CRM)' : `Inspect ${t.label}`}
                    style={{ borderLeftColor: t.accentHex }}
                    className="tag-3d-btn pointer-events-auto cursor-pointer hover:scale-105 hover:bg-slate-900 transition-transform px-1.5 py-0.5 rounded bg-slate-950/85 backdrop-blur-sm border border-slate-700/70 border-l-[3px] text-[8.5px] font-mono font-bold text-slate-100 whitespace-nowrap shadow"
                  >
                    {t.label}
                    {t.sleeping ? ' 💤' : ''}
                  </button>
                </div>
              )
          )}
        </div>

        {/* Camera Hint Pill (hidden on tiny mobile viewports so it never covers agents) */}
        <div className="pointer-events-none hidden md:block absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/75 border border-slate-700/60 text-[10px] text-slate-300">
          🖱️ Drag to orbit • Scroll to zoom • Click Pam for CRM
        </div>

        {/* Compact Clickable Character Inspector Overlay */}
        {inspected && (
          <div className="ui-pop-in absolute bottom-2 left-2 right-2 max-h-[46%] overflow-y-auto bg-[#0d1526]/95 border border-sky-400/60 rounded-xl p-2.5 text-xs shadow-2xl backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-amber-300 text-xs truncate">{inspected.title}</div>
                <div className="text-[10.5px] text-sky-300 font-medium">
                  {inspected.role} • <span className="text-emerald-300 font-mono text-[10px]">{inspected.model}</span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close character inspector"
                onClick={() => setInspected(null)}
                className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold hover:bg-slate-700 shrink-0"
              >
                ✕
              </button>
            </div>
            <p className="text-[11px] text-slate-200 mt-1 leading-snug">{inspected.desc}</p>
            {inspected.hasCrmLink && (
              <button
                type="button"
                onClick={() => {
                  setInspected(null);
                  onOpenCustomerRegistry();
                }}
                className="mt-2 px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-[11px] inline-flex items-center gap-1.5 shadow"
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" /> Open Customer Registry (CRM)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Live Executive Narrator Bar */}
      <div className="office-narrator px-3.5 py-2 flex flex-col justify-between min-h-[78px] shrink-0">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1 min-w-0">
          <span className="font-mono font-bold text-sky-300 text-[11px] sm:text-xs truncate min-w-0">
            ▶ {speaker}
          </span>
          <span className="text-[9.5px] sm:text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 shrink-0">
            {pill}
          </span>
        </div>
        <div className="text-[11px] sm:text-xs text-slate-100 leading-snug my-1 line-clamp-2">{dialogText}</div>
        <div className="flex items-center justify-between text-[10px] text-slate-400 gap-2 min-w-0">
          <span className="truncate min-w-0">🛡️ Dwight • 🎧 Pam (CRM) • ⚖️ 4-AI Jury • 💤 GPT-5 • 👑 Boss</span>
          <span className="text-sky-400 font-semibold shrink-0">
            {activeOrg.approvalMode === 'baa' ? 'BAA Mode' : 'Auto-Pilot'}
          </span>
        </div>
      </div>
    </div>
  );
};

export default Office3DCanvas;
