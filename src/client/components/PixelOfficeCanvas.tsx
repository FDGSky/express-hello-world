import React, { useEffect, useRef, useState } from 'react';
import type { ApprovalTicket, OfficeEvent, Organization, SystemStatus } from '../../shared/types.js';
import { playOfficeSfx } from '../sfx.js';

interface PixelOfficeCanvasProps {
  activeOrg: Organization;
  eventQueue: OfficeEvent[];
  tickets: ApprovalTicket[];
  activeModels?: SystemStatus['activeModels'];
  soundEnabled: boolean;
  pendingBossCount: number;
  totalProcessed: number;
  totalBlocked: number;
}

interface InspectedEntity {
  title: string;
  role: string;
  model: string;
  desc: string;
}

interface AgentSprite {
  key: string;
  label: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  waypoints: Array<{ x: number; y: number }>;
  hair: string;
  hairHi: string;
  shirt: string;
  tie?: string;
  jacket?: string;
  skin: string;
  skinShade: string;
  glasses?: boolean;
  headset?: boolean;
  mustache?: boolean;
  sleeping?: boolean;
  carryColor: string | null;
  workingTimer: number;
  bubble: string;
  bubbleColor: string;
  bubbleTimer: number;
  bobOffset: number;
}

interface FloatingFx {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const LOGICAL_W = 480;
const LOGICAL_H = 290;

export const PixelOfficeCanvas: React.FC<PixelOfficeCanvasProps> = ({
  activeOrg,
  eventQueue,
  tickets,
  activeModels,
  soundEnabled,
  pendingBossCount,
  totalProcessed,
  totalBlocked,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [currentEvent, setCurrentEvent] = useState<OfficeEvent | null>(null);
  const [inspected, setInspected] = useState<InspectedEntity | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const playedIdsRef = useRef<Set<string>>(new Set());
  const pendingPlayRef = useRef<OfficeEvent[]>([]);
  const playingTimerRef = useRef<number | null>(null);

  const activeOrgRef = useRef<Organization>(activeOrg);
  const pendingBossRef = useRef<number>(pendingBossCount);
  const activeStationRef = useRef<{ zone: string; color: string; timer: number }>({
    zone: '',
    color: '#38bdf8',
    timer: 0,
  });
  const tableFolderRef = useRef<{ visible: boolean; color: string }>({
    visible: false,
    color: '#38bdf8',
  });
  const scanBeamRef = useRef<{ active: boolean; color: string; timer: number }>({
    active: false,
    color: '#22c55e',
    timer: 0,
  });
  const fxRef = useRef<FloatingFx[]>([]);

  // Delivery truck animation state (Dispatch Bay bottom-right)
  const truckRef = useRef<{
    x: number;
    state: 'parked' | 'loading' | 'driving_out' | 'returning';
    timer: number;
    hasPapers: boolean;
    paperColor: string;
  }>({
    x: 382,
    state: 'parked',
    timer: 0,
    hasPapers: false,
    paperColor: '#38bdf8',
  });

  // Office Mascot: "Bandit" the pixel office cat
  const mascotRef = useRef({
    x: 240,
    y: 128,
    targetX: 240,
    targetY: 128,
    pauseTimer: 90,
    bubble: '',
    bubbleTimer: 0,
  });

  // 9 Detailed Pixel-Art Characters inspired by The Office
  const agentsRef = useRef<Record<string, AgentSprite>>({
    dwight: {
      key: 'dwight',
      label: 'DWIGHT',
      x: 62,
      y: 92,
      homeX: 62,
      homeY: 92,
      waypoints: [],
      hair: '#5c3a1e',
      hairHi: '#7c532e',
      shirt: '#eab308',
      tie: '#78350f',
      skin: '#fbd38d',
      skinShade: '#eab676',
      glasses: true,
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#facc15',
      bubbleTimer: 0,
      bobOffset: 0,
    },
    pam: {
      key: 'pam',
      label: 'PAM',
      x: 64,
      y: 214,
      homeX: 64,
      homeY: 214,
      waypoints: [],
      hair: '#9a4714',
      hairHi: '#c26525',
      shirt: '#fce7f3',
      jacket: '#f472b6',
      skin: '#fde68a',
      skinShade: '#f3cf72',
      headset: true,
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#38bdf8',
      bubbleTimer: 0,
      bobOffset: 1.4,
    },
    brand_ver: {
      key: 'brand_ver',
      label: 'BRAND QA',
      x: 170,
      y: 98,
      homeX: 170,
      homeY: 98,
      waypoints: [],
      hair: '#1e293b',
      hairHi: '#475569',
      shirt: '#e0f2fe',
      jacket: '#0284c7',
      tie: '#0c4a6e',
      skin: '#fed7aa',
      skinShade: '#f3bc82',
      glasses: true,
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#38bdf8',
      bubbleTimer: 0,
      bobOffset: 2.3,
    },
    msg_ver: {
      key: 'msg_ver',
      label: 'MSG QA',
      x: 244,
      y: 98,
      homeX: 244,
      homeY: 98,
      waypoints: [],
      hair: '#78350f',
      hairHi: '#b45309',
      shirt: '#fef3c7',
      jacket: '#d97706',
      skin: '#fbd38d',
      skinShade: '#e5b86e',
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#f59e0b',
      bubbleTimer: 0,
      bobOffset: 3.1,
    },
    claude: {
      key: 'claude',
      label: 'CLAUDE',
      x: 184,
      y: 184,
      homeX: 184,
      homeY: 184,
      waypoints: [],
      hair: '#451a03',
      hairHi: '#6b2f0e',
      shirt: '#f8fafc',
      tie: '#2563eb',
      skin: '#fed7aa',
      skinShade: '#eabf91',
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#f59e0b',
      bubbleTimer: 0,
      bobOffset: 0.7,
    },
    gemini: {
      key: 'gemini',
      label: 'GEMINI',
      x: 242,
      y: 184,
      homeX: 242,
      homeY: 184,
      waypoints: [],
      hair: '#1e1b4b',
      hairHi: '#3730a3',
      shirt: '#e0f2fe',
      jacket: '#0369a1',
      skin: '#fcd34d',
      skinShade: '#eab308',
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#38bdf8',
      bubbleTimer: 0,
      bobOffset: 2.1,
    },
    gpt: {
      key: 'gpt',
      label: 'GPT',
      x: 184,
      y: 244,
      homeX: 184,
      homeY: 244,
      waypoints: [],
      hair: '#1f2937',
      hairHi: '#374151',
      shirt: '#d1fae5',
      jacket: '#065f46',
      skin: '#c27834',
      skinShade: '#9a5b22',
      glasses: true,
      mustache: true,
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#10b981',
      bubbleTimer: 0,
      bobOffset: 3.2,
    },
    deepseek: {
      key: 'deepseek',
      label: 'DEEPSEEK',
      x: 242,
      y: 244,
      homeX: 242,
      homeY: 244,
      waypoints: [],
      hair: '#52525b',
      hairHi: '#71717a',
      shirt: '#f3e8ff',
      jacket: '#6b21a8',
      tie: '#3b0764',
      skin: '#fed7aa',
      skinShade: '#e5b887',
      glasses: true,
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#a855f7',
      bubbleTimer: 0,
      bobOffset: 4.1,
    },
    michael: {
      key: 'michael',
      label: 'BOSS',
      x: 396,
      y: 94,
      homeX: 396,
      homeY: 94,
      waypoints: [],
      hair: '#111827',
      hairHi: '#334155',
      shirt: '#f8fafc',
      jacket: '#1e293b',
      tie: '#dc2626',
      skin: '#fbd38d',
      skinShade: '#e3b870',
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#fbbf24',
      bubbleTimer: 0,
      bobOffset: 0.4,
    },
    manager: {
      key: 'manager',
      label: 'AI MGR',
      x: 322,
      y: 174,
      homeX: 322,
      homeY: 174,
      waypoints: [],
      hair: '#94a3b8', // silver-haired executive director
      hairHi: '#e2e8f0',
      shirt: '#fef3c7',
      jacket: '#1e1b4b', // deep executive navy
      tie: '#f59e0b', // gold executive tie
      skin: '#fed7aa',
      skinShade: '#e5b887',
      glasses: true,
      mustache: true,
      sleeping: true, // sleeps until Dwight wakes him for VIP/high-importance!
      carryColor: null,
      workingTimer: 0,
      bubble: '',
      bubbleColor: '#fbbf24',
      bubbleTimer: 0,
      bobOffset: 1.9,
    },
  });

  useEffect(() => {
    activeOrgRef.current = activeOrg;
  }, [activeOrg]);

  useEffect(() => {
    pendingBossRef.current = pendingBossCount;
  }, [pendingBossCount]);

  // Enqueue any unseen events and play them sequentially with 1.15s pacing so every walk/action is clearly visible
  useEffect(() => {
    if (eventQueue.length === 0) {
      playedIdsRef.current.clear();
      pendingPlayRef.current = [];
      setCurrentEvent(null);
      return;
    }

    let added = false;
    for (const evt of eventQueue) {
      if (!playedIdsRef.current.has(evt.id)) {
        playedIdsRef.current.add(evt.id);
        pendingPlayRef.current.push(evt);
        added = true;
      }
    }

    const pump = () => {
      if (pendingPlayRef.current.length === 0) {
        playingTimerRef.current = null;
        return;
      }
      const next = pendingPlayRef.current.shift()!;
      setCurrentEvent(next);
      playingTimerRef.current = window.setTimeout(pump, 1150);
    };

    if (added && playingTimerRef.current === null) {
      pump();
    }
  }, [eventQueue]);

  useEffect(() => {
    return () => {
      if (playingTimerRef.current !== null) clearTimeout(playingTimerRef.current);
    };
  }, []);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Choreograph physical multi-waypoint agent actions for the active event
  useEffect(() => {
    if (!currentEvent) return;
    const ag = agentsRef.current;
    const folderColor = currentEvent.orgSlug === 'cleaning' ? '#38bdf8' : '#a78bfa';
    const sfx = (k: Parameters<typeof playOfficeSfx>[0]) => {
      if (soundEnabledRef.current) playOfficeSfx(k);
    };

    const setBubble = (key: string, text: string, color: string, duration = 140) => {
      if (!ag[key]) return;
      ag[key].bubble = text;
      ag[key].bubbleColor = color;
      ag[key].bubbleTimer = duration;
    };

    const walk = (key: string, pts: Array<{ x: number; y: number }>, carry: string | null) => {
      if (!ag[key]) return;
      ag[key].waypoints = pts.map((p) => ({ ...p }));
      ag[key].carryColor = carry;
    };

    const launchTruck = (color: string) => {
      truckRef.current = {
        x: 382,
        state: 'loading',
        timer: 42,
        hasPapers: true,
        paperColor: color,
      };
    };

    switch (currentEvent.stage) {
      case 'incoming_sms':
        sfx('sms');
        activeStationRef.current = { zone: 'security', color: '#38bdf8', timer: 110 };
        fxRef.current.push({ x: 24, y: 74, text: `SMS ${currentEvent.ticketCode}!`, color: '#34d399', life: 95 });
        walk('dwight', [{ x: 26, y: 86 }, { x: 62, y: 92 }], folderColor);
        setBubble('dwight', 'HALT! GRABBING SMS', '#facc15', 140);
        break;

      case 'security_scanning':
        sfx('scan');
        activeStationRef.current = { zone: 'security', color: '#38bdf8', timer: 120 };
        ag.dwight.carryColor = folderColor;
        ag.dwight.workingTimer = 90;
        scanBeamRef.current = { active: true, color: '#38bdf8', timer: 115 };
        setBubble('dwight', 'SCANNING VIRUS/URL', '#38bdf8', 145);
        break;

      case 'security_blocked':
        sfx('alarm');
        activeStationRef.current = { zone: 'security', color: '#ef4444', timer: 160 };
        scanBeamRef.current = { active: true, color: '#ef4444', timer: 165 };
        ag.dwight.carryColor = '#ef4444';
        setBubble('dwight', 'THREAT BLOCKED!', '#ef4444', 190);
        mascotRef.current.bubble = 'HISS! 😾';
        mascotRef.current.bubbleTimer = 110;
        fxRef.current.push({ x: 62, y: 54, text: 'QUARANTINED!', color: '#f43f5e', life: 120 });
        setTimeout(() => {
          walk('dwight', [{ x: ag.dwight.homeX, y: ag.dwight.homeY }], null);
        }, 1200);
        break;

      case 'security_passed':
        activeStationRef.current = { zone: 'reception', color: '#22c55e', timer: 110 };
        scanBeamRef.current = { active: true, color: '#22c55e', timer: 70 };
        setBubble('dwight', 'SAFE! TO PAM', '#22c55e', 110);
        walk(
          'dwight',
          [{ x: 62, y: 174 }, { x: ag.dwight.homeX, y: ag.dwight.homeY }],
          folderColor
        );
        fxRef.current.push({ x: 64, y: 66, text: 'SAFE ✓', color: '#4ade80', life: 80 });
        break;

      case 'agent_drafting':
        activeStationRef.current = { zone: 'qa', color: folderColor, timer: 130 };
        ag.dwight.carryColor = null;
        walk(
          'pam',
          [
            { x: 122, y: 180 },
            { x: currentEvent.orgSlug === 'cleaning' ? 162 : 212, y: 74 },
            { x: 262, y: 74 },
            { x: 205, y: 118 },
            { x: ag.pam.homeX, y: ag.pam.homeY },
          ],
          folderColor
        );
        ag.brand_ver.workingTimer = 110;
        ag.msg_ver.workingTimer = 110;
        ag.brand_ver.carryColor = folderColor;
        ag.msg_ver.carryColor = folderColor;
        setBubble('pam', 'DB + CAL → DRAFT!', '#38bdf8', 135);
        setBubble('brand_ver', 'BRAND CHECK...', '#38bdf8', 145);
        setBubble('msg_ver', 'MSG CHECK...', '#f59e0b', 145);
        fxRef.current.push({
          x: currentEvent.orgSlug === 'cleaning' ? 162 : 212,
          y: 52,
          text: currentEvent.orgSlug === 'cleaning' ? 'CLEANING DB!' : 'REALTY DB!',
          color: folderColor,
          life: 90,
        });
        break;

      case 'jury_deliberating':
        sfx('jury');
        activeStationRef.current = { zone: 'jury', color: '#a855f7', timer: 160 };
        tableFolderRef.current = { visible: true, color: folderColor };
        walk(
          'brand_ver',
          [{ x: 124, y: 132 }, { x: 124, y: 206 }, { x: 158, y: 206 }, { x: 124, y: 132 }, { x: ag.brand_ver.homeX, y: ag.brand_ver.homeY }],
          folderColor
        );
        ag.msg_ver.carryColor = null;
        ag.claude.workingTimer = 150;
        ag.gemini.workingTimer = 150;
        ag.gpt.workingTimer = 150;
        ag.deepseek.workingTimer = 150;
        setBubble('brand_ver', 'TO 4-AI TABLE!', '#4ade80', 95);
        // Rapid staggered 4-pillar conference table debate!
        setBubble('claude', '1. BRAND VOICE?', '#f59e0b', 110);
        setTimeout(() => setBubble('gemini', '2. CHAT CONTEXT?', '#38bdf8', 110), 260);
        setTimeout(() => setBubble('gpt', '3. SALES TONE?', '#10b981', 110), 520);
        setTimeout(() => setBubble('deepseek', '4. POLICY RISK?', '#a855f7', 110), 780);
        break;

      case 'manager_waking':
        sfx('boss_bell');
        activeStationRef.current = { zone: 'jury', color: '#fbbf24', timer: 150 };
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 140;
        setBubble('dwight', 'VIP! WAKE MGR!', '#fbbf24', 130);
        setBubble('manager', 'AWAKE! VIP ALERT!', '#fbbf24', 160);
        fxRef.current.push({ x: 322, y: 150, text: '⚡ MANAGER AWAKE!', color: '#fbbf24', life: 120 });
        break;

      case 'manager_overseeing':
        sfx('jury');
        activeStationRef.current = { zone: 'jury', color: '#fbbf24', timer: 170 };
        ag.manager.sleeping = false;
        ag.manager.workingTimer = 150;
        // High-Tier Manager walks right up to the Conference Table to supervise all 4 jurors!
        walk(
          'manager',
          [{ x: 282, y: 214 }, { x: 282, y: 190 }, { x: ag.manager.homeX, y: ag.manager.homeY }],
          '#fbbf24'
        );
        setBubble('manager', 'SUPERVISING 4 AIs!', '#fbbf24', 175);
        fxRef.current.push({ x: 266, y: 170, text: 'GPT-5 OVERSIGHT', color: '#fbbf24', life: 115 });
        break;

      case 'jury_rewrite':
        sfx('scan');
        activeStationRef.current = { zone: 'boss', color: '#f43f5e', timer: 120 };
        walk('michael', [{ x: 324, y: 124 }, { x: ag.michael.homeX, y: ag.michael.homeY }], '#f43f5e');
        setBubble('michael', 'REWRITE THIS!', '#f43f5e', 145);
        setBubble('pam', 'REWRITING, BOSS!', '#f9a8d4', 135);
        break;

      case 'boss_pending':
        sfx('boss_bell');
        activeStationRef.current = { zone: 'boss', color: '#fbbf24', timer: 180 };
        tableFolderRef.current.visible = false;
        walk(
          'claude',
          [{ x: 126, y: 206 }, { x: 126, y: 132 }, { x: 326, y: 120 }, { x: 126, y: 132 }, { x: ag.claude.homeX, y: ag.claude.homeY }],
          folderColor
        );
        ag.michael.carryColor = folderColor;
        ag.michael.workingTimer = 120;
        setBubble('michael', 'REVIEWING DRAFT', '#fbbf24', 220);
        setTimeout(() => {
          ag.manager.sleeping = true;
        }, 2500);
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
        fxRef.current.push({ x: 396, y: 50, text: 'BOSS APPROVAL!', color: '#fbbf24', life: 120 });
        break;

      case 'auto_sent':
        sfx('approve_truck');
        activeStationRef.current = { zone: 'dock', color: '#34d399', timer: 150 };
        tableFolderRef.current.visible = false;
        setTimeout(() => {
          ag.manager.sleeping = true;
        }, 2200);
        if (currentEvent.jurorVotes) {
          for (const v of currentEvent.jurorVotes) {
            setBubble(v.jurorId, `${v.overallScore}% ✓`, '#4ade80', 150);
          }
        }
        walk(
          'claude',
          [{ x: 322, y: 224 }, { x: 368, y: 232 }, { x: ag.claude.homeX, y: ag.claude.homeY }],
          folderColor
        );
        launchTruck(folderColor);
        mascotRef.current.bubble = 'PURR ♥';
        mascotRef.current.bubbleTimer = 120;
        fxRef.current.push({ x: 400, y: 205, text: 'TRUCK DISPATCH!', color: '#34d399', life: 120 });
        break;

      case 'boss_approved':
        sfx('approve_truck');
        activeStationRef.current = { zone: 'dock', color: '#22c55e', timer: 160 };
        ag.michael.carryColor = '#22c55e';
        walk(
          'michael',
          [{ x: 326, y: 120 }, { x: 326, y: 228 }, { x: 368, y: 232 }, { x: 326, y: 120 }, { x: ag.michael.homeX, y: ag.michael.homeY }],
          '#22c55e'
        );
        setBubble('michael', 'APPROVED! SHIP IT!', '#22c55e', 165);
        launchTruck(folderColor);
        mascotRef.current.bubble = 'MEOW! ♥';
        mascotRef.current.bubbleTimer = 120;
        fxRef.current.push({ x: 396, y: 50, text: 'STAMPED ✓', color: '#4ade80', life: 110 });
        fxRef.current.push({ x: 400, y: 205, text: 'PAPERS LOADED!', color: '#38bdf8', life: 120 });
        break;

      case 'boss_rejected':
        sfx('reject');
        activeStationRef.current = { zone: 'boss', color: '#ef4444', timer: 140 };
        ag.michael.carryColor = null;
        setBubble('michael', 'REJECTED & LOGGED', '#ef4444', 170);
        fxRef.current.push({ x: 396, y: 50, text: 'LOGGED REJECT ✕', color: '#f43f5e', life: 115 });
        break;

      default:
        break;
    }
  }, [currentEvent]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let frame = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const scale = Math.max(2, Math.floor(((rect.width || 680) * dpr) / LOGICAL_W));
      canvas.width = LOGICAL_W * scale;
      canvas.height = LOGICAL_H * scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.imageSmoothingEnabled = false;
    };
    resize();
    window.addEventListener('resize', resize);

    const px = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    };

    const drawText = (text: string, x: number, y: number, color: string, size = 5.5, align: CanvasTextAlign = 'left') => {
      ctx.fillStyle = color;
      ctx.font = `bold ${size}px "JetBrains Mono", monospace`;
      ctx.textAlign = align;
      ctx.fillText(text, Math.round(x), Math.round(y));
    };

    const drawPlant = (x: number, y: number) => {
      px(x + 2, y + 10, 10, 10, '#7c2d12');
      px(x + 1, y + 8, 12, 3, '#9a3412');
      px(x, y + 1, 14, 8, '#15803d');
      px(x + 2, y - 3, 10, 6, '#16a34a');
      px(x + 4, y - 5, 6, 4, '#22c55e');
    };

    const drawMascotCat = () => {
      const m = mascotRef.current;
      const dx = m.targetX - m.x;
      const dy = m.targetY - m.y;
      const dist = Math.hypot(dx, dy);
      const walking = dist > 1;
      if (walking) {
        m.x += (dx / dist) * 0.55;
        m.y += (dy / dist) * 0.55;
      } else {
        m.pauseTimer--;
        if (m.pauseTimer <= 0) {
          // Wander around safe bullpen spots
          const spots = [
            { x: 114, y: 122 },
            { x: 298, y: 132 },
            { x: 118, y: 244 },
            { x: 300, y: 256 },
            { x: 205, y: 132 },
          ];
          const pick = spots[Math.floor(Math.random() * spots.length)];
          m.targetX = pick.x;
          m.targetY = pick.y;
          m.pauseTimer = 140 + Math.floor(Math.random() * 120);
        }
      }

      const cx = Math.round(m.x);
      const cy = Math.round(m.y + (walking ? Math.sin(frame * 0.35) * 0.8 : 0));
      const tailWag = Math.round(Math.sin(frame * 0.16) * 2);

      // Shadow
      px(cx - 5, cy + 5, 11, 2, 'rgba(15,23,42,0.28)');
      // Tail
      px(cx - 7, cy - 1 + tailWag, 3, 2, '#f97316');
      px(cx - 8, cy - 3 + tailWag, 2, 3, '#fb923c');
      // Body (ginger tabby "Bandit")
      px(cx - 5, cy, 9, 5, '#ea580c');
      px(cx - 4, cy + 1, 7, 3, '#fb923c');
      px(cx - 2, cy + 1, 2, 1, '#9a3412'); // tabby stripe
      px(cx + 1, cy + 1, 2, 1, '#9a3412');
      // Paws
      px(cx - 4, cy + 4, 2, 2, '#fff7ed');
      px(cx + 2, cy + 4, 2, 2, '#fff7ed');
      // Head + ears
      px(cx + 2, cy - 5, 7, 6, '#fb923c');
      px(cx + 2, cy - 7, 2, 2, '#ea580c');
      px(cx + 7, cy - 7, 2, 2, '#ea580c');
      px(cx + 3, cy - 6, 1, 1, '#fda4af');
      px(cx + 7, cy - 6, 1, 1, '#fda4af');
      // Eyes + pink nose
      px(cx + 3, cy - 3, 1, 1, '#0f172a');
      px(cx + 7, cy - 3, 1, 1, '#0f172a');
      px(cx + 5, cy - 2, 1, 1, '#fb7185');
      // Little tag
      drawText('BANDIT', cx + 1, cy + 11, '#7c2d12', 4.3, 'center');

      if (m.bubbleTimer > 0) {
        m.bubbleTimer--;
        px(cx - 12, cy - 17, 28, 8, '#0f172a');
        px(cx - 11, cy - 16, 26, 6, '#fffdf5');
        drawText(m.bubble, cx + 2, cy - 11.5, '#ea580c', 4.3, 'center');
      }
    };

    const drawDeliveryTruck = () => {
      const tr = truckRef.current;
      // Update truck animation
      if (tr.state === 'loading') {
        tr.timer--;
        if (tr.timer <= 0) tr.state = 'driving_out';
      } else if (tr.state === 'driving_out') {
        tr.x += 1.9;
        if (tr.x > LOGICAL_W + 20) {
          tr.state = 'returning';
          tr.hasPapers = false;
          tr.x = LOGICAL_W + 18;
        }
      } else if (tr.state === 'returning') {
        tr.x -= 1.3;
        if (tr.x <= 382) {
          tr.x = 382;
          tr.state = 'parked';
        }
      }

      const tx = Math.round(tr.x);
      const ty = 224;
      const bounce = tr.state === 'driving_out' || tr.state === 'returning' ? (frame % 6 < 3 ? 0 : 1) : 0;

      // Asphalt loading dock road
      px(340, 212, 136, 70, '#334155');
      px(340, 212, 136, 3, '#64748b');
      // Yellow loading bay hazard stripes
      for (let sx = 344; sx < 470; sx += 12) {
        px(sx, 216, 6, 3, '#facc15');
      }
      // Dashed white road centerline
      for (let rx = 346; rx < 472; rx += 14) {
        px(rx, 258, 8, 2, '#94a3b8');
      }
      drawText('5. DISPATCH DOCK (SMS TRUCK)', 344, 208, '#065f46', 5.2);

      // Exhaust puffs while driving
      if (tr.state === 'driving_out') {
        const puff = (frame % 16) / 2;
        px(tx - 8 - puff, ty + 20, 4, 4, 'rgba(226,232,240,0.65)');
        px(tx - 15 - puff, ty + 17, 5, 5, 'rgba(226,232,240,0.4)');
      }

      // Truck shadow
      px(tx + 2, ty + 28, 72, 4, 'rgba(15,23,42,0.45)');

      // Cargo box (openable rear with visible paper stacks!)
      px(tx, ty + bounce, 48, 25, '#0f172a'); // outline
      px(tx + 1, ty + 1 + bounce, 46, 23, '#f8fafc');
      px(tx + 1, ty + 18 + bounce, 46, 5, '#0ea5e9'); // blue delivery stripe
      drawText('SMS POST', tx + 24, ty + 12 + bounce, '#0f172a', 5.2, 'center');
      drawText('EXPRESS', tx + 24, ty + 17 + bounce, '#0369a1', 4.3, 'center');

      // Paper stacks inside/loading at the rear of the truck!
      if (tr.hasPapers) {
        px(tx - 6, ty + 10 + bounce, 9, 13, '#0f172a');
        px(tx - 5, ty + 11 + bounce, 7, 11, '#fffdf5');
        px(tx - 4, ty + 13 + bounce, 5, 2, tr.paperColor);
        px(tx - 4, ty + 16 + bounce, 5, 2, tr.paperColor);
        px(tx - 4, ty + 19 + bounce, 5, 2, '#22c55e');
      }

      // Cab (front of truck)
      px(tx + 48, ty + 6 + bounce, 24, 19, '#0f172a');
      px(tx + 49, ty + 7 + bounce, 22, 17, '#0284c7');
      // Windshield
      px(tx + 54, ty + 9 + bounce, 14, 7, '#bae6fd');
      px(tx + 56, ty + 10 + bounce, 4, 5, '#e0f2fe');
      // Headlight (glows when driving)
      px(tx + 70, ty + 18 + bounce, 3, 4, tr.state === 'driving_out' ? '#fef08a' : '#facc15');
      if (tr.state === 'driving_out') {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.25)';
        ctx.fillRect(tx + 73, ty + 15 + bounce, 22, 10);
      }

      // Wheels with hubcaps
      const drawWheel = (wx: number) => {
        px(wx, ty + 23, 10, 8, '#0f172a');
        px(wx + 2, ty + 25, 6, 4, '#64748b');
        px(wx + 4, ty + 26, 2, 2, '#e2e8f0');
      };
      drawWheel(tx + 8);
      drawWheel(tx + 54);
    };

    const drawCharacter = (a: AgentSprite) => {
      let walking = false;
      if (a.waypoints.length > 0) {
        const next = a.waypoints[0];
        const dx = next.x - a.x;
        const dy = next.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 2.2) {
          walking = true;
          a.x += (dx / dist) * 2.25;
          a.y += (dy / dist) * 2.25;
        } else {
          a.x = next.x;
          a.y = next.y;
          a.waypoints.shift();
          if (a.waypoints.length === 0 && Math.hypot(a.x - a.homeX, a.y - a.homeY) < 4) {
            a.carryColor = null;
          }
        }
      }

      const working = a.workingTimer > 0;
      if (working) a.workingTimer--;

      const bob = walking
        ? Math.sin(frame * 0.42) * 1.6
        : working
          ? Math.sin(frame * 0.55 + a.bobOffset) * 1.1
          : Math.sin(frame * 0.08 + a.bobOffset) * 0.45;
      const cx = Math.round(a.x);
      const cy = Math.round(a.y + bob);

      // Typing / thinking sparks above active working agents
      if (working && !walking && frame % 12 < 6) {
        px(cx - 10, cy - 12, 2, 2, '#facc15');
        px(cx + 8, cy - 14, 2, 2, '#38bdf8');
      }

      // Soft ground shadow
      px(cx - 7, a.y + 10, 14, 3, 'rgba(15, 23, 42, 0.34)');

      // Trousers & shoes
      const legShift = walking ? Math.round(Math.sin(frame * 0.4) * 1.8) : 0;
      px(cx - 5, cy + 5 + legShift, 4, 5, '#1e293b');
      px(cx + 1, cy + 5 - legShift, 4, 5, '#1e293b');
      px(cx - 5, cy + 9 + legShift, 4, 2, '#0f172a');
      px(cx + 1, cy + 9 - legShift, 4, 2, '#0f172a');

      // Torso outline + shaded jacket/shirt + collar + tie
      px(cx - 7, cy - 4, 14, 10, '#0f172a');
      px(cx - 6, cy - 3, 12, 8, a.jacket || a.shirt);
      if (a.jacket) {
        px(cx - 2, cy - 3, 4, 8, a.shirt);
      }
      if (a.tie) {
        px(cx - 1, cy - 2, 2, 7, a.tie);
      }

      // Arms + hands
      px(cx - 9, cy - 2, 3, 7, '#0f172a');
      px(cx - 8, cy - 1, 2, 5, a.jacket || a.shirt);
      px(cx - 8, cy + 4, 2, 2, a.skin);
      px(cx + 6, cy - 2, 3, 7, '#0f172a');
      px(cx + 6, cy - 1, 2, 5, a.jacket || a.shirt);
      px(cx + 6, cy + 4, 2, 2, a.skin);

      // Head with outline + shading
      px(cx - 7, cy - 16, 14, 13, '#0f172a');
      px(cx - 6, cy - 15, 12, 11, a.skin);
      px(cx - 6, cy - 6, 12, 2, a.skinShade);

      // Hair with highlight
      px(cx - 7, cy - 18, 14, 5, a.hair);
      px(cx - 5, cy - 17, 10, 2, a.hairHi);
      px(cx - 7, cy - 14, 2, 4, a.hair);
      px(cx + 5, cy - 14, 2, 4, a.hair);

      // Eyes (closed with floating Zzz when sleeping!)
      if (a.sleeping && !walking) {
        px(cx - 4, cy - 9, 3, 1, '#0f172a');
        px(cx + 1, cy - 9, 3, 1, '#0f172a');
        const zShift = Math.floor(frame / 18) % 6;
        drawText('Z', cx + 8, cy - 16 - zShift, '#93c5fd', 5.2, 'left');
        drawText('z', cx + 13, cy - 20 - ((zShift + 2) % 6), '#bfdbfe', 4.3, 'left');
      } else {
        px(cx - 4, cy - 10, 2, 2, '#0f172a');
        px(cx + 2, cy - 10, 2, 2, '#0f172a');
        px(cx - 4, cy - 10, 1, 1, '#ffffff');
        px(cx + 2, cy - 10, 1, 1, '#ffffff');
      }

      // Glasses
      if (a.glasses) {
        px(cx - 5, cy - 11, 4, 1, '#334155');
        px(cx + 1, cy - 11, 4, 1, '#334155');
        px(cx - 5, cy - 8, 4, 1, '#334155');
        px(cx + 1, cy - 8, 4, 1, '#334155');
        px(cx - 1, cy - 10, 2, 1, '#334155');
      }

      if (a.mustache) {
        px(cx - 3, cy - 6, 6, 2, '#1f2937');
      }

      if (a.headset) {
        px(cx - 8, cy - 14, 2, 6, '#0f172a');
        px(cx - 7, cy - 8, 4, 1, '#0f172a');
      }

      // Colored company folder
      if (a.carryColor) {
        px(cx + 6, cy - 2, 8, 6, '#0f172a');
        px(cx + 7, cy - 1, 6, 4, a.carryColor);
        px(cx + 8, cy, 4, 1, '#ffffff');
      }

      // Crisp name badge
      const lw = Math.max(30, a.label.length * 4.4 + 8);
      px(cx - lw / 2, a.y + 13, lw, 8, 'rgba(15,23,42,0.88)');
      drawText(a.label, cx, a.y + 19, '#f8fafc', 5, 'center');

      // Speech bubble
      if (a.bubbleTimer > 0) {
        a.bubbleTimer--;
        const bw = Math.min(98, Math.max(42, a.bubble.length * 4 + 10));
        const bx = Math.max(4, Math.min(LOGICAL_W - bw - 4, cx - bw / 2));
        const by = cy - 33;
        px(bx - 1, by - 1, bw + 2, 12, '#0f172a');
        px(bx, by, bw, 10, '#fffdf5');
        px(bx, by, 3, 10, a.bubbleColor);
        drawText(a.bubble.slice(0, 20), bx + bw / 2 + 1, by + 7.2, '#0f172a', 5, 'center');
      }
    };

    const drawChair = (x: number, y: number, color = '#334155') => {
      px(x, y + 7, 12, 3, 'rgba(15,23,42,0.28)');
      px(x + 1, y, 10, 8, '#0f172a');
      px(x + 2, y + 1, 8, 6, color);
      px(x + 2, y + 1, 8, 2, 'rgba(255,255,255,0.18)');
    };

    const drawMonitor = (x: number, y: number, screenColor: string, active = false) => {
      px(x, y, 18, 11, '#0f172a');
      px(x + 1, y + 1, 16, 8, '#1e293b');
      px(x + 2, y + 2, 14, 6, screenColor);
      // Animated scanlines / code lines on screen
      if (active) {
        const shift = Math.floor(frame / 8) % 3;
        px(x + 3, y + 3 + shift, 8, 1, '#ffffff');
        px(x + 3, y + 6 - Math.min(2, shift), 10, 1, 'rgba(255,255,255,0.75)');
      } else {
        px(x + 3, y + 3, 6, 1, 'rgba(255,255,255,0.55)');
      }
      // Keyboard + mouse
      px(x + 3, y + 12, 10, 3, '#cbd5e1');
      px(x + 15, y + 12, 3, 3, '#94a3b8');
    };

    const render = () => {
      frame++;
      const org = activeOrgRef.current;
      const actZone = activeStationRef.current.timer > 0 ? activeStationRef.current.zone : '';
      if (activeStationRef.current.timer > 0) activeStationRef.current.timer--;

      // 1. Rich Warm Office Carpet with subtle weave & woven hallway runner
      px(0, 0, LOGICAL_W, LOGICAL_H, '#d2c8b4');
      for (let gx = 0; gx < LOGICAL_W; gx += 16) {
        for (let gy = 36; gy < LOGICAL_H; gy += 16) {
          if ((gx / 16 + gy / 16) % 2 === 0) {
            px(gx, gy, 16, 16, '#cabfa8');
          }
          px(gx + 2, gy + 2, 2, 1, 'rgba(255,255,255,0.14)');
        }
      }

      // Soft warm hallway guide path dots (animated flow indicator!)
      const dotPhase = Math.floor(frame / 10) % 4;
      const flowDots: Array<[number, number]> = [
        [62, 134], [62, 144],
        [124, 174], [124, 152], [124, 134],
        [162, 134], [204, 134], [246, 134], [288, 134], [320, 134],
        [324, 166], [324, 194], [324, 224],
      ];
      flowDots.forEach(([dx, dy], idx) => {
        const lit = idx % 4 === dotPhase;
        px(dx, dy, 3, 3, lit ? org.accentColor : 'rgba(100,116,139,0.28)');
      });

      // 2. Top Wall with depth wainscoting, wood trim, corkboard, ticking clock, and Venetian blinds
      px(0, 0, LOGICAL_W, 36, '#ebe5d9');
      px(0, 26, LOGICAL_W, 6, '#d9d0be'); // wainscot lower panel
      px(0, 32, LOGICAL_W, 3, '#785a3c'); // hardwood baseboard trim
      px(0, 35, LOGICAL_W, 3, 'rgba(15,23,42,0.16)'); // wall drop shadow on floor

      const drawWindow = (wx: number, ww: number) => {
        px(wx - 2, 3, ww + 4, 24, '#64748b');
        px(wx - 1, 4, ww + 2, 22, '#334155');
        px(wx, 5, ww, 20, '#38bdf8');
        px(wx, 5, ww, 7, '#bae6fd');
        // Soft pixel cloud outside
        px(wx + 8, 9, 12, 3, '#f8fafc');
        px(wx + 11, 7, 6, 2, '#ffffff');
        for (let by = 7; by < 24; by += 3) {
          px(wx + 1, by, ww - 2, 1, '#e2e8f0');
        }
        // Sill
        px(wx - 2, 26, ww + 4, 2, '#94a3b8');
      };
      drawWindow(14, 52);
      drawWindow(80, 40);
      drawWindow(356, 108); // Boss corner office panoramic window

      // Wall Clock (between window & banner) with animated hand!
      px(130, 8, 14, 14, '#1e293b');
      px(132, 10, 10, 10, '#f8fafc');
      px(136, 14, 2, 2, '#0f172a');
      const clkAngle = (frame * 0.04) % (Math.PI * 2);
      px(136 + Math.round(Math.cos(clkAngle) * 3), 14 + Math.round(Math.sin(clkAngle) * 3), 2, 2, '#ef4444');
      px(137, 11, 1, 4, '#0f172a');

      // Corkboard with colorful sticky notes next to Boss wall
      px(326, 7, 22, 16, '#7c2d12');
      px(328, 9, 18, 12, '#c28b52');
      px(330, 11, 4, 4, '#fef08a');
      px(336, 11, 4, 4, '#f472b6');
      px(341, 12, 3, 4, '#7dd3fc');
      px(332, 16, 4, 3, '#86efac');

      // Company Wall Signboard (premium wood & neon accent)
      px(152, 4, 166, 24, '#0f172a');
      px(154, 6, 162, 20, '#1e293b');
      px(154, 6, 5, 20, org.accentColor);
      px(311, 6, 5, 20, org.accentColor);
      drawText(org.name.toUpperCase(), 235, 15.5, '#f8fafc', 6.1, 'center');
      drawText(
        org.approvalMode === 'baa' ? 'MODE: BOSS APPROVES ALL (BAA)' : 'MODE: AUTO-PILOT + ESCALATION',
        235,
        22.5,
        org.approvalMode === 'baa' ? '#fbbf24' : '#34d399',
        4.6,
        'center'
      );

      // Helper for glowing active zone border
      const drawZoneHighlight = (x: number, y: number, w: number, h: number, zoneName: string, col: string) => {
        if (actZone !== zoneName) return;
        const pulse = frame % 18 < 9;
        ctx.strokeStyle = pulse ? col : 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      };

      // 3. ZONE 1 (Top-Left): SECURITY DESK (DWIGHT)
      px(6, 42, 112, 86, 'rgba(30, 41, 59, 0.12)');
      px(6, 42, 112, 3, '#475569');
      px(6, 126, 112, 2, 'rgba(15,23,42,0.18)');
      drawZoneHighlight(6, 42, 112, 86, 'security', activeStationRef.current.color);
      drawText('1. SECURITY DESK', 11, 53, '#1e293b', 5.3);
      // Entrance SMS Glass Door
      px(6, 68, 10, 36, '#334155');
      px(8, 70, 6, 32, '#38bdf8');
      px(9, 72, 2, 28, '#bae6fd'); // glass shine
      drawText('SMS', 19, 88, '#0f172a', 5);
      // Dwight's Chair + Beveled Desk + Scanner Monitor + RED STAPLER IN JELLO!
      drawChair(56, 95, '#78350f');
      px(42, 88, 46, 4, 'rgba(15,23,42,0.22)'); // desk drop shadow
      px(40, 70, 48, 20, '#451a03');
      px(42, 72, 44, 16, '#854d0e');
      px(42, 72, 44, 2, '#a16207'); // wood highlight
      drawMonitor(54, 65, scanBeamRef.current.timer > 0 ? scanBeamRef.current.color : '#22c55e', scanBeamRef.current.timer > 0);
      // Iconic Yellow Jell-O with Red Stapler inside!
      px(77, 74, 7, 6, '#facc15');
      px(79, 76, 3, 2, '#dc2626');
      // Siren Beacon
      const beaconOn = scanBeamRef.current.timer > 0;
      if (beaconOn) scanBeamRef.current.timer--;
      px(101, 48, 10, 10, '#0f172a');
      px(102, 49, 8, 8, beaconOn ? (frame % 10 < 5 ? scanBeamRef.current.color : '#0f172a') : '#16a34a');
      if (beaconOn) {
        ctx.fillStyle = `${scanBeamRef.current.color}38`;
        ctx.fillRect(24, 66, 66, 38);
      }

      // 4. ZONE 2 (Bottom-Left): RECEPTION DESK (PAM) + BANDIT'S CAT BED
      px(6, 152, 112, 130, 'rgba(56, 189, 248, 0.09)');
      px(6, 152, 112, 2, '#0284c7');
      drawZoneHighlight(6, 152, 112, 130, 'reception', '#38bdf8');
      drawText('2. RECEPTION AI', 11, 163, '#1e3a8a', 5.3);
      drawChair(58, 218, '#be185d');
      // Reception L-desk with shadow & trim
      px(22, 208, 82, 4, 'rgba(15,23,42,0.22)');
      px(20, 190, 84, 18, '#5c2d12');
      px(22, 192, 80, 14, '#9a5b22');
      px(22, 192, 80, 2, '#c27834');
      px(20, 208, 16, 36, '#5c2d12');
      px(22, 208, 12, 34, '#9a5b22');
      drawMonitor(52, 184, '#38bdf8', agentsRef.current.pam.workingTimer > 0);
      px(27, 196, 11, 6, '#1e293b'); // reception phone
      px(86, 193, 7, 8, '#f472b6'); // reception candy jar
      px(88, 195, 3, 4, '#fdf2f8');
      drawPlant(12, 258);
      // Cozy Cat Bed + Food Bowl for Bandit!
      px(82, 260, 22, 14, '#7c2d12');
      px(84, 262, 18, 10, '#fdba74');
      px(70, 266, 7, 5, '#38bdf8');
      px(71, 267, 5, 3, '#92400e');

      // 5. ZONE 3 (Top-Center): VERIFICATION WING (BRAND QA + MSG QA)
      px(134, 42, 174, 86, 'rgba(99, 102, 241, 0.09)');
      px(134, 42, 174, 3, '#4338ca');
      px(134, 126, 174, 2, 'rgba(15,23,42,0.16)');
      drawZoneHighlight(134, 42, 174, 86, 'qa', '#6366f1');
      drawText('3. VERIFICATION DESKS', 140, 52, '#312e81', 5.3);
      // Isolated DB Cabinets + EST Calendar with 3D tops
      const drawCabinet = (x: number, w: number, col: string, dark: string, label: string) => {
        px(x, 56, w, 14, dark);
        px(x + 1, 57, w - 2, 11, col);
        px(x + w / 2 - 4, 65, 8, 1, '#ffffff');
        drawText(label, x + w / 2, 64, '#ffffff', 4.6, 'center');
      };
      drawCabinet(142, 46, '#0284c7', '#0c4a6e', 'CLEAN DB');
      drawCabinet(196, 46, '#7c3aed', '#4c1d95', 'REALTY DB');
      drawCabinet(250, 50, '#ef4444', '#7f1d1d', 'EST CAL');

      // Brand QA Desk + Chair
      drawChair(164, 102, '#0369a1');
      px(148, 92, 46, 3, 'rgba(15,23,42,0.2)');
      px(146, 76, 48, 17, '#451a03');
      px(148, 78, 44, 13, '#92400e');
      drawMonitor(161, 71, '#38bdf8', agentsRef.current.brand_ver.workingTimer > 0);

      // Message QA Desk + Chair
      drawChair(238, 102, '#b45309');
      px(222, 92, 46, 3, 'rgba(15,23,42,0.2)');
      px(220, 76, 48, 17, '#451a03');
      px(222, 78, 44, 13, '#92400e');
      drawMonitor(235, 71, '#f59e0b', agentsRef.current.msg_ver.workingTimer > 0);

      // Bullpen Break Corner: Watercooler + Coffee Maker between QA & Boss!
      px(314, 52, 14, 10, '#bae6fd');
      px(312, 62, 18, 18, '#f1f5f9');
      px(315, 68, 4, 2, '#3b82f6');
      px(321, 68, 4, 2, '#ef4444');
      px(312, 86, 18, 14, '#78350f');
      px(315, 88, 6, 8, '#1e293b'); // coffee pot
      px(323, 89, 5, 6, '#f472b6'); // donut box

      // 6. ZONE 4 (Bottom-Center): CONFERENCE ROOM — 4-AI JURY
      px(134, 146, 174, 136, '#ddd5c4');
      // Subtle blue-gray conference carpet rug
      px(144, 164, 154, 108, '#cfc7b5');
      // Glass-trimmed walls with depth
      px(134, 146, 174, 4, '#475569');
      px(134, 147, 174, 1, '#94a3b8');
      px(134, 146, 4, 136, '#475569');
      px(304, 146, 4, 136, '#475569');
      px(134, 278, 174, 4, '#475569');
      px(134, 198, 4, 28, '#d2c8b4'); // doorway
      drawZoneHighlight(134, 146, 174, 136, 'jury', '#a855f7');
      drawText('4. CONFERENCE ROOM (4-AI JURY)', 142, 159, '#1e293b', 5.2);
      // Conference Chairs
      drawChair(178, 186, '#1e40af');
      drawChair(236, 186, '#0369a1');
      drawChair(178, 244, '#065f46');
      drawChair(236, 244, '#6b21a8');
      // Beveled Mahogany Conference Table with shadow
      px(166, 230, 100, 4, 'rgba(15,23,42,0.26)');
      px(162, 198, 104, 34, '#451a03');
      px(164, 200, 100, 30, '#854d0e');
      px(166, 202, 96, 26, '#9a3412');
      px(166, 202, 96, 2, '#c2410c');
      // Laptops / scorecards on table
      px(176, 206, 13, 7, '#f1f5f9');
      px(238, 206, 13, 7, '#f1f5f9');
      px(176, 218, 13, 7, '#f1f5f9');
      px(238, 218, 13, 7, '#f1f5f9');
      drawText('BRAND + CONTEXT', 214, 217, '#fde68a', 4.9, 'center');
      if (tableFolderRef.current.visible) {
        const glow = frame % 16 < 8;
        px(206, 204, 16, 10, glow ? '#fef08a' : '#0f172a');
        px(208, 206, 12, 6, tableFolderRef.current.color);
        px(210, 208, 8, 2, '#ffffff');
      }

      // 7. ZONE 5 (Top-Right): BOSS CORNER OFFICE (MICHAEL)
      px(336, 42, 138, 114, '#e3dac8');
      // Executive Burgundy & Gold Rug!
      px(352, 64, 106, 74, '#7c2d12');
      px(355, 67, 100, 68, '#991b1b');
      px(358, 70, 94, 62, '#7f1d1d');
      // Warm sunbeams slanting from panoramic blinds
      ctx.fillStyle = 'rgba(254, 249, 195, 0.14)';
      ctx.fillRect(358, 42, 24, 52);
      ctx.fillRect(396, 42, 24, 52);
      ctx.fillRect(434, 42, 24, 52);
      // Walls + glass door
      px(336, 42, 4, 114, '#475569');
      px(336, 152, 138, 4, '#475569');
      px(336, 108, 4, 28, '#e3dac8');
      drawZoneHighlight(336, 42, 138, 114, 'boss', '#fbbf24');
      drawText('BOSS CORNER OFFICE', 345, 53, '#7c2d12', 5.3);
      // Plush Boss Chair
      drawChair(390, 96, '#0f172a');
      // Executive Mahogany Desk with shadow
      px(366, 124, 74, 4, 'rgba(15,23,42,0.3)');
      px(362, 100, 78, 25, '#3b1504');
      px(364, 102, 74, 21, '#78350f');
      px(364, 102, 74, 2, '#b45309');
      drawMonitor(384, 104, pendingBossRef.current > 0 ? '#fbbf24' : '#38bdf8', pendingBossRef.current > 0);
      // World's Best Boss Mug + Rising Pixel Steam!
      px(420, 109, 7, 7, '#ffffff');
      px(427, 110, 2, 5, '#cbd5e1');
      px(421, 111, 5, 2, '#f59e0b');
      const steamY = (frame >> 4) % 4;
      px(422, 105 - steamY, 2, 2, 'rgba(255,255,255,0.55)');
      px(425, 103 - ((steamY + 2) % 4), 1, 2, 'rgba(255,255,255,0.45)');
      drawPlant(452, 58);

      if (pendingBossRef.current > 0) {
        const pulse = frame % 24 < 12;
        px(450, 46, 16, 14, pulse ? '#f59e0b' : '#78350f');
        drawText(String(pendingBossRef.current), 458, 55.5, '#0f172a', 7, 'center');
      }

      // 7b. SLEEPING MANAGER AI LOUNGE (Naps until Dwight flags VIP/High-Importance!)
      const mgrAwake = !agentsRef.current.manager.sleeping;
      px(310, 160, 25, 32, mgrAwake ? 'rgba(251, 191, 36, 0.22)' : 'rgba(59, 130, 246, 0.14)');
      px(310, 160, 25, 2, mgrAwake ? '#fbbf24' : '#3b82f6');
      // Plush leather recliner chair
      px(314, 178, 16, 4, 'rgba(15,23,42,0.28)'); // shadow
      px(314, 168, 16, 12, '#0f172a');
      px(315, 169, 14, 10, '#78350f'); // backrest
      px(316, 171, 12, 7, '#b45309'); // cushion
      px(313, 172, 3, 7, '#451a03'); // left armrest
      px(328, 172, 3, 7, '#451a03'); // right armrest
      drawText(mgrAwake ? 'VIP!' : 'NAP', 322, 166.5, mgrAwake ? '#b45309' : '#1d4ed8', 4.3, 'center');

      // 8. ZONE 6 (Bottom-Right): DISPATCH DOCK + DELIVERY TRUCK CARRYING PAPERS
      drawZoneHighlight(338, 198, 138, 86, 'dock', '#34d399');
      drawDeliveryTruck();

      // 9. Draw Office Mascot ("Bandit" the Cat) & All 10 Characters sorted by Y
      drawMascotCat();
      const sortedAgents = Object.values(agentsRef.current).sort((a, b) => a.y - b.y);
      for (const sprite of sortedAgents) {
        drawCharacter(sprite);
      }

      // 10. Floating FX
      fxRef.current = fxRef.current.filter((fx) => {
        fx.life--;
        fx.y -= 0.25;
        const alpha = Math.min(1, fx.life / 25);
        ctx.save();
        ctx.globalAlpha = alpha;
        const w = fx.text.length * 4.4 + 10;
        px(fx.x - w / 2, fx.y - 8, w, 10, 'rgba(15, 23, 42, 0.92)');
        drawText(fx.text, fx.x, fx.y, fx.color, 5.2, 'center');
        ctx.restore();
        return fx.life > 0;
      });

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const scoredTickets = tickets.filter((t) => t.avgOverallScore > 0);
  const avgJuryPct = scoredTickets.length
    ? Math.round(scoredTickets.reduce((s, t) => s + t.avgOverallScore, 0) / scoredTickets.length)
    : 100;
  const selfCorrected = tickets.filter((t) => t.attempts > 1).length;
  const autoSentCount = tickets.filter((t) => t.status === 'auto_sent').length;
  const autoPilotRate = tickets.length ? Math.round((autoSentCount / tickets.length) * 100) : 0;

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const lx = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const ly = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;

    if (soundEnabledRef.current) playOfficeSfx('click');

    // Check Bandit the Cat
    const m = mascotRef.current;
    if (Math.hypot(lx - m.x, ly - m.y) < 18) {
      m.bubble = 'PRRR! 🐱';
      m.bubbleTimer = 100;
      setInspected({
        title: 'BANDIT (Office Mascot)',
        role: 'Morale & Threat Sense',
        model: '100% Pure Cat',
        desc: 'Patrols the bullpen, hisses at security threats, and celebrates every approved SMS truck dispatch.',
      });
      return;
    }

    // Check SMS Express Truck
    const tr = truckRef.current;
    if (lx >= tr.x - 10 && lx <= tr.x + 80 && ly >= 216 && ly <= 264) {
      setInspected({
        title: 'SMS POST EXPRESS (Dispatch Truck)',
        role: 'Outbound SMS & Twilio Gateway',
        model: 'Twilio REST API / Simulator',
        desc: 'Loads verified/approved reply packets and delivers them straight to the customer’s phone.',
      });
      return;
    }

    // Check all 9 pixel agents
    const profiles: Record<string, InspectedEntity> = {
      dwight: {
        title: 'DWIGHT — Security Officer',
        role: '4-Layer Threat & Jailbreak Shield',
        model: 'Magic Bytes + EICAR + URLhaus + VirusTotal v3',
        desc: 'Blocks spoofed .EXE-as-.PNG files, malicious URLs inside docs, phishing links, and AI prompt-injection attacks.',
      },
      pam: {
        title: 'PAM — Reception & Support AI',
        role: 'Multimodal Customer Drafting',
        model: activeModels?.support || 'openai/gpt-4o-mini',
        desc: 'Reads verified customer photos/PDFs, queries the isolated company catalog + EST calendar, and drafts replies.',
      },
      brand_ver: {
        title: 'BRAND QA — Coherence Specialist',
        role: 'Brand Voice & Isolation Check',
        model: 'Pre-Jury Policy Gate',
        desc: 'Verifies USD pricing, EST formatting, and ensures zero cross-company leakage between Cleaning & Real Estate.',
      },
      msg_ver: {
        title: 'MSG QA — Context Specialist',
        role: 'Conversation Continuity Check',
        model: 'Thread Context Gate',
        desc: 'Checks that the draft directly answers the customer’s latest SMS and matches their phone thread history.',
      },
      claude: {
        title: 'CLAUDE SONNET — Juror #1 (Brand Guardian)',
        role: 'Pillar 1: Brand Coherence & Promises',
        model: activeModels?.claude || 'anthropic/claude-sonnet-5.5',
        desc: 'Upgraded to Claude Sonnet! Audits brand tone, USD pricing, and triggers auto-rewrites on unsupported claims.',
      },
      gemini: {
        title: 'GEMINI — Juror #2 (Context & Schedule)',
        role: 'Pillar 2: Chat Continuity & EST Slots',
        model: activeModels?.gemini || 'google/gemini-3.8-flash',
        desc: 'Validates multi-turn thread history, verified attachments, and EST appointment accuracy.',
      },
      gpt: {
        title: 'GPT — Juror #3 (Sales Tone & Clarity)',
        role: 'Pillar 3: Customer Experience & SMS Conciseness',
        model: activeModels?.gpt || 'openai/gpt-4o-mini',
        desc: 'Audits warmth, sales clarity, and crisp SMS readability.',
      },
      deepseek: {
        title: 'DEEPSEEK — Juror #4 (Policy & Risk)',
        role: 'Pillar 4: Tenant Isolation & Discount Caps',
        model: activeModels?.deepseek || 'deepseek/deepseek-chat',
        desc: 'Catches unauthorized discount traps, cross-business leaks, and legal/policy violations.',
      },
      manager: {
        title: 'AI MANAGER (Sleeping Executive Supervisor)',
        role: 'High-Tier Oversight Over All 4 Jurors',
        model: activeModels?.manager || 'openai/gpt-5',
        desc: 'Sleeps (Zzz) to save cost until Dwight detects a VIP/High-Importance message or split Jury — then wakes up to supervise all 4 jurors!',
      },
      michael: {
        title: 'REGIONAL BOSS — Human-in-the-Loop',
        role: 'Final Sign-Off (PC & iPhone PWA)',
        model: 'Human Executive Authority',
        desc: 'Approves, Edits, Rewrites, or Rejects (with logged reason) in BAA mode or whenever escalated.',
      },
    };

    for (const ag of Object.values(agentsRef.current)) {
      if (Math.hypot(lx - ag.x, ly - ag.y) < 19) {
        ag.bubble = ag.sleeping ? 'ZZZ... VIP ONLY!' : 'AT YOUR SERVICE!';
        ag.bubbleColor = ag.sleeping ? '#fbbf24' : '#38bdf8';
        ag.bubbleTimer = 85;
        setInspected(profiles[ag.key] || null);
        return;
      }
    }

    setInspected(null);
  };

  const speaker = currentEvent?.speaker || 'MINI OFFICE HQ';
  const dialogText =
    currentEvent?.message ||
    'Click any character in the office to inspect their AI role, or send an SMS on the left to watch Security Dwight, Reception Pam, Brand/Msg QA, the 4-AI Jury, Sleeping Manager AI, Boss Michael, Bandit, and the SMS Truck!';
  const pill = currentEvent?.statusPill || 'IDLE • READY';

  return (
    <div className="flex flex-col justify-between rounded-xl overflow-hidden gba-frame bg-[#1e1b2e] h-full min-h-[480px]">
      <div className="bg-[#2b2640] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] border-b-2 border-[#14111f] font-pixel shrink-0">
        <span className="font-extrabold text-amber-400 truncate">
          2. LIVE PIXEL OFFICE // THE OFFICE HQ (HD)
        </span>
        <span className="font-bold text-slate-300 shrink-0">
          Tickets: {totalProcessed} • Blocked: {totalBlocked}
        </span>
      </div>

      {/* Executive KPI Strip */}
      <div className="bg-[#161325] px-3 py-1 border-b border-[#2b2640] grid grid-cols-4 gap-2 text-[10px] font-pixel shrink-0">
        <div className="text-center">
          <span className="text-slate-400">JURY AVG </span>
          <strong className="text-emerald-400">{avgJuryPct}%</strong>
        </div>
        <div className="text-center">
          <span className="text-slate-400">SELF-FIXED </span>
          <strong className="text-sky-400">{selfCorrected}</strong>
        </div>
        <div className="text-center">
          <span className="text-slate-400">THREATS </span>
          <strong className="text-rose-400">{totalBlocked}</strong>
        </div>
        <div className="text-center">
          <span className="text-slate-400">AUTO-PILOT </span>
          <strong className="text-amber-400">{autoPilotRate}%</strong>
        </div>
      </div>

      <div className="w-full flex-1 min-h-0 relative bg-[#181526] flex items-center justify-center overflow-hidden p-1.5">
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          title="Click any character, Bandit the Cat, or the SMS Truck to inspect"
          style={{ aspectRatio: '480 / 290' }}
          className="w-full max-h-full h-auto block pixel-canvas rounded shadow-lg cursor-pointer"
        />

        {/* Clickable Character Inspector Overlay */}
        {inspected && (
          <div className="absolute bottom-2.5 left-2.5 right-2.5 bg-[#0f172a]/95 border-2 border-amber-400/70 rounded-xl p-2.5 text-xs shadow-2xl backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-pixel font-extrabold text-amber-400 text-[11px]">{inspected.title}</div>
                <div className="text-[10px] text-sky-300 font-semibold">
                  {inspected.role} • <span className="text-emerald-300">{inspected.model}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspected(null)}
                className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold hover:bg-slate-700"
              >
                ✕
              </button>
            </div>
            <p className="text-[11px] text-slate-200 mt-1 leading-snug">{inspected.desc}</p>
          </div>
        )}
      </div>

      <div className="gba-dialog text-[#1e1b2e] px-3.5 py-2 flex flex-col justify-between min-h-[104px] font-pixel shrink-0">
        <div className="flex items-center justify-between gap-2 border-b border-[#e2d6b5] pb-1">
          <span className="font-extrabold text-indigo-900 text-xs truncate">▶ {speaker}</span>
          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-200 text-amber-950 shrink-0">
            {pill}
          </span>
        </div>
        <div className="text-xs font-bold leading-snug text-stone-900 my-1 line-clamp-2">
          {dialogText}
        </div>
        <div className="flex items-center justify-between text-[10px] font-bold text-stone-600 flex-wrap gap-1">
          <span>🛡️ SECURITY • 🎧 RECEPTION • ⚖️ 4-AI JURY • 😴 MGR AI • 🚚 TRUCK • 🐱 BANDIT</span>
          <span className="text-indigo-800">{activeOrg.name}</span>
        </div>
      </div>
    </div>
  );
};
