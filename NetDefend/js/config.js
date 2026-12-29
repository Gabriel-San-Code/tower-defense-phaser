const GAME_CONFIG = {
  width: 800,
  height: 520,
  tileSize: 40,
  startBandwidth: 210,
  startIntegrity: 100,
  spawnIntervalMs: 1300,
  route: [
    { x: 20,  y: 100 },
    { x: 180, y: 100 },
    { x: 180, y: 260 },
    { x: 340, y: 260 },
    { x: 340, y: 100 },
    { x: 500, y: 100 },
    { x: 500, y: 420 },
    { x: 660, y: 420 },
    { x: 660, y: 220 },
    { x: 740, y: 220 }
  ]
};

const TOWERS = {
  firewall: {
    name: 'Firewall Stateful',
    cost: 65,
    color: 0x38bdf8,
    range: 135,
    fireRate: 650,
    damage: 22,
    hp: 110,
    defense: 2,
    auraRadius: 0,
    canReveal: false
  },
  ids: {
    name: 'IDS/IPS System',
    cost: 85,
    color: 0xa855f7,
    range: 130,
    fireRate: 880,
    damage: 14,
    hp: 100,
    defense: 2,
    auraRadius: 0,
    canReveal: true
  },
  dpi: {
    name: 'Deep Packet Inspection',
    cost: 120,
    color: 0xf59e0b,
    range: 160,
    fireRate: 1350,
    damage: 70,
    hp: 130,
    defense: 3,
    auraRadius: 0,
    canReveal: true
  },
  comm: {
    name: 'Torre de Comunicação',
    cost: 80,
    color: 0x2dd4bf,
    range: 0,
    fireRate: 999999,
    damage: 0,
    hp: 110,
    defense: 2,
    auraRadius: 145,
    canReveal: true
  }
};

const PACKETS = {
  http_legit: {
    name: 'HTTP Legítimo',
    color: 0x22c55e,
    radius: 10,
    hp: 40,
    speed: 1.35,
    isLegitimate: true,
    bandwidthOnServer: 18,
    bandwidthOnError: -12,
    serverDamage: 0
  },
  ddos: {
    name: 'Enxame DDoS',
    color: 0xfacc15,
    radius: 8,
    hp: 40,
    speed: 2.05,
    isLegitimate: false,
    bandwidthReward: 10,
    serverDamage: 6
  },
  trojan: {
    name: 'Trojan Mascarado',
    color: 0xc084fc,
    disguiseColor: 0x22c55e,
    radius: 11,
    hp: 125,
    speed: 1.4,
    isLegitimate: false,
    masked: true,
    bandwidthReward: 18,
    serverDamage: 14
  },
  saboteur: {
    name: 'Worm Sabotador',
    color: 0xf97316,
    radius: 11,
    hp: 135,
    speed: 1.2,
    isLegitimate: false,
    attacksTowers: true,
    towerAttackRange: 120,
    towerAttackRate: 1250,
    towerDamage: 18,
    bandwidthReward: 22,
    serverDamage: 10
  },
  ransomware: {
    name: 'Ransomware',
    color: 0xef4444,
    radius: 15,
    hp: 240,
    speed: 0.8,
    isLegitimate: false,
    bandwidthReward: 32,
    serverDamage: 28
  }
};

PACKETS.boss_leviathan = {
  name: 'BOSS: Leviathan Ransom',
  color: 0xdc2626,
  radius: 22,
  hp: 880,
  speed: 0.62,
  isLegitimate: false,
  isBoss: true,
  bandwidthReward: 65,
  serverDamage: 50
};

const CONSUMABLES_CONFIG = {
  overclock_dmg: {
    name: 'Overclock Dano',
    desc: '+45% dano das torres',
    useCost: 50,
    upgBaseCost: 55
  },
  turbo_rate: {
    name: 'Turbo Cadência',
    desc: '+35% vel. disparo',
    useCost: 50,
    upgBaseCost: 55
  },
  srv_patch: {
    name: 'Patch Integridade',
    desc: '+20 HP SRV e regen/s',
    useCost: 55,
    upgBaseCost: 60
  },
  srv_shield: {
    name: 'Escudo Firewall SRV',
    desc: '+15 Defesa no Servidor',
    useCost: 50,
    upgBaseCost: 55
  }
};