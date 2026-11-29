import type { Provider, Technology, VesselType } from '@fleet/contracts';
import { imoWithCheckDigit } from '@fleet/contracts';

export interface SeedLink {
  provider: Provider;
  technology: Technology;
  role: 'PRIMARY' | 'BACKUP';
  intervalSeconds: 30 | 60 | 120;
  profileName?: string;
}

export interface SeedVessel {
  name: string;
  imo: string;
  type: VesselType;
  flag: string;
  homePort: string;
  missedReportsOverride?: number;
  retired?: boolean;
  links: SeedLink[];
}

export const SEED_PASSWORD = 'Passw0rd!';

export const SEED_USERS = [
  { name: 'Priya Raman', email: 'admin@demo.com', role: 'ADMIN' },
  { name: 'Ravi Kumar', email: 'operator@demo.com', role: 'OPERATOR' },
  { name: 'Ahmed Al Mansoori', email: 'ahmed@demo.com', role: 'OPERATOR' },
  { name: 'Sara Thomas', email: 'viewer@demo.com', role: 'VIEWER' },
] as const;

export const SEED_QUALITY_RULES = [
  { name: 'Fast internet: standard', latency: 150, loss: 2, down: 10, up: 2, technology: 'LEO', description: null },
  { name: 'Medium internet: standard', latency: 1000, loss: 3, down: 2, up: 0.5, technology: 'GEO_VSAT', description: null },
  { name: 'Slow internet: standard', latency: 1500, loss: 5, down: 0.1, up: 0.05, technology: 'L_BAND', description: null },
  { name: 'Fast internet: small plan', latency: 200, loss: 3, down: 2, up: 0.5, technology: null, description: 'Small tugs on capped plans' },
  { name: 'Fast internet: high demand', latency: 120, loss: 1, down: 50, up: 10, technology: null, description: 'Passenger ferries' },
] as const;

const starlinkMain = (intervalSeconds: 30 | 60 = 30, profileName?: string): SeedLink => ({
  provider: 'STARLINK',
  technology: 'LEO',
  role: 'PRIMARY',
  intervalSeconds,
  profileName,
});
const onewebMain = (): SeedLink => ({ provider: 'ONEWEB', technology: 'LEO', role: 'PRIMARY', intervalSeconds: 30 });
const vsatBackup = (provider: Provider = 'MARLINK_VSAT'): SeedLink => ({
  provider,
  technology: 'GEO_VSAT',
  role: 'BACKUP',
  intervalSeconds: 60,
});
const vsatMain = (): SeedLink => ({ provider: 'SPEEDCAST_VSAT', technology: 'GEO_VSAT', role: 'PRIMARY', intervalSeconds: 60 });
const inmarsatMain = (): SeedLink => ({ provider: 'INMARSAT_FBB', technology: 'L_BAND', role: 'PRIMARY', intervalSeconds: 120 });
const iridiumBackup = (): SeedLink => ({ provider: 'IRIDIUM_CERTUS', technology: 'L_BAND', role: 'BACKUP', intervalSeconds: 120 });

type Row = [string, VesselType, string, string, SeedLink[], Partial<SeedVessel>?];

const ROWS: Row[] = [
  ['MV Jebel Ali Trader', 'CONTAINER_FEEDER', 'UAE', 'Jebel Ali', [starlinkMain(), vsatBackup()]],
  ['MV Ocean Pearl', 'FERRY', 'Malta', 'Southampton', [starlinkMain(), vsatBackup()]],
  ['MV Arabian King', 'TANKER', 'Panama', 'Jebel Ali', [starlinkMain(), vsatBackup()]],
  ['Dredger Chennai Pride', 'DREDGER', 'India', 'Chennai', [starlinkMain(), vsatBackup()], { missedReportsOverride: 6 }],
  ['MV Gulf Horizon', 'CONTAINER_FEEDER', 'UAE', 'Jebel Ali', [starlinkMain(), vsatBackup()]],
  ['MV Rotterdam Bridge', 'CONTAINER_FEEDER', 'Netherlands', 'Rotterdam', [starlinkMain(), vsatBackup()]],
  ['MV Mundra Express', 'CONTAINER_FEEDER', 'India', 'Mundra', [starlinkMain(), vsatBackup()]],
  ['PSV Southampton Endeavour', 'OFFSHORE_SUPPORT', 'United Kingdom', 'Southampton', [inmarsatMain(), iridiumBackup()]],
  ['Tug Sokhna Star', 'TUG', 'Egypt', 'Sokhna', [starlinkMain(30, 'Fast internet: small plan')]],
  ['Tug Al Hamriya', 'TUG', 'UAE', 'Jebel Ali', [starlinkMain(30, 'Fast internet: small plan'), vsatBackup()]],
  ['MV Khalifa Port Star', 'CONTAINER_FEEDER', 'UAE', 'Khalifa Port', [starlinkMain(), vsatBackup()]],
  ['MV Port Rashid Spirit', 'FERRY', 'UAE', 'Port Rashid', [starlinkMain(30, 'Fast internet: high demand'), vsatBackup()]],
  ['MV Pearl of Sokhna', 'FERRY', 'Egypt', 'Sokhna', [starlinkMain(), vsatBackup('SPEEDCAST_VSAT')]],
  ['MV Nhava Sheva Link', 'CONTAINER_FEEDER', 'India', 'Nhava Sheva', [onewebMain(), vsatBackup()]],
  ['MV Callao Voyager', 'CONTAINER_FEEDER', 'Peru', 'Callao', [starlinkMain(60), vsatBackup()]],
  ['MV Posorja Breeze', 'CONTAINER_FEEDER', 'Ecuador', 'Posorja', [starlinkMain(), vsatBackup('SPEEDCAST_VSAT')]],
  ['MV Berbera Dawn', 'CONTAINER_FEEDER', 'Somaliland', 'Berbera', [vsatMain(), iridiumBackup()]],
  ['MV Dakar Atlantic', 'CONTAINER_FEEDER', 'Senegal', 'Dakar', [starlinkMain(), vsatBackup()]],
  ['MV London Gateway', 'CONTAINER_FEEDER', 'United Kingdom', 'London Gateway', [starlinkMain(), vsatBackup()]],
  ['MV Antwerp Crown', 'CONTAINER_FEEDER', 'Belgium', 'Antwerp', [onewebMain(), vsatBackup()]],
  ['MV Constanta Star', 'TANKER', 'Romania', 'Constanta', [starlinkMain(60), vsatBackup()]],
  ['MV Prince Rupert', 'CONTAINER_FEEDER', 'Canada', 'Prince Rupert', [starlinkMain(), vsatBackup()]],
  ['MV Saint John Spirit', 'TANKER', 'Canada', 'Saint John', [starlinkMain(), vsatBackup('SPEEDCAST_VSAT')]],
  ['MV Fraser Surrey', 'CONTAINER_FEEDER', 'Canada', 'Vancouver', [starlinkMain(), vsatBackup()]],
  ['MV Karachi Crescent', 'TANKER', 'Pakistan', 'Karachi', [vsatMain(), iridiumBackup()]],
  ['MV Qasim Venture', 'TANKER', 'Pakistan', 'Port Qasim', [starlinkMain(), vsatBackup()]],
  ['MV Jeddah Falcon', 'CONTAINER_FEEDER', 'Saudi Arabia', 'Jeddah', [starlinkMain(), vsatBackup()]],
  ['MV Aden Gulf', 'TANKER', 'Yemen', 'Aden', [inmarsatMain()]],
  ['MV Limassol Bay', 'FERRY', 'Cyprus', 'Limassol', [starlinkMain(30, 'Fast internet: high demand'), vsatBackup()]],
  ['MV Tarragona Sun', 'TANKER', 'Spain', 'Tarragona', [starlinkMain(), vsatBackup()]],
  ['MV Laem Chabang', 'CONTAINER_FEEDER', 'Thailand', 'Laem Chabang', [onewebMain(), vsatBackup('SPEEDCAST_VSAT')]],
  ['MV Qingdao Pioneer', 'CONTAINER_FEEDER', 'China', 'Qingdao', [starlinkMain(), vsatBackup()]],
  ['MV Busan Harmony', 'CONTAINER_FEEDER', 'South Korea', 'Busan', [starlinkMain(60), vsatBackup()]],
  ['MV Surabaya Wave', 'FERRY', 'Indonesia', 'Surabaya', [starlinkMain(), vsatBackup()]],
  ['MV Cochin Spice', 'CONTAINER_FEEDER', 'India', 'Cochin', [starlinkMain(), vsatBackup()]],
  ['MV Kandla Sunrise', 'TANKER', 'India', 'Kandla', [starlinkMain(), vsatBackup()]],
  ['MV Visakha Glory', 'CONTAINER_FEEDER', 'India', 'Visakhapatnam', [starlinkMain(), vsatBackup()]],
  ['MV Maputo Trader', 'CONTAINER_FEEDER', 'Mozambique', 'Maputo', [vsatMain(), iridiumBackup()]],
  ['MV Luanda Express', 'TANKER', 'Angola', 'Luanda', [starlinkMain(), vsatBackup()]],
  ['MV Sokhna Express', 'FERRY', 'Egypt', 'Sokhna', [starlinkMain(), vsatBackup()]],
  ['PSV Mundra Supporter', 'OFFSHORE_SUPPORT', 'India', 'Mundra', [inmarsatMain(), iridiumBackup()]],
  ['PSV Gulf Guardian', 'OFFSHORE_SUPPORT', 'UAE', 'Jebel Ali', [starlinkMain(60), iridiumBackup()]],
  ['Tug Jebel Ali Power', 'TUG', 'UAE', 'Jebel Ali', [starlinkMain(30, 'Fast internet: small plan')]],
  ['Tug Rotterdam Hercules', 'TUG', 'Netherlands', 'Rotterdam', [starlinkMain(), vsatBackup()]],
  ['Tug Chennai Bull', 'TUG', 'India', 'Chennai', [starlinkMain()]],
  ['Tug Southampton Titan', 'TUG', 'United Kingdom', 'Southampton', [starlinkMain(), vsatBackup()]],
  ['Dredger Mundra Digger', 'DREDGER', 'India', 'Mundra', [starlinkMain(), vsatBackup()]],
  ['Dredger Jebel Ali Reach', 'DREDGER', 'UAE', 'Jebel Ali', [starlinkMain(), vsatBackup()]],
  ['MV Sokhna Trader', 'CONTAINER_FEEDER', 'Egypt', 'Sokhna', [starlinkMain(), vsatBackup()]],
  ['MV Jebel Ali Mariner', 'TANKER', 'UAE', 'Jebel Ali', [starlinkMain(), vsatBackup()]],
  ['MV Old Harbour', 'CONTAINER_FEEDER', 'UAE', 'Jebel Ali', [vsatMain()], { retired: true }],
];

/** ~50 active vessels plus one retired one, with valid IMO numbers. */
export const SEED_VESSELS: SeedVessel[] = ROWS.map(([name, type, flag, homePort, links, extra], index) => ({
  name,
  imo: imoWithCheckDigit(String(900_000 + ((index * 7_919 + 12_345) % 99_999))),
  type,
  flag,
  homePort,
  links,
  ...extra,
}));

export const SEED_ALERT_RULES = [
  {
    name: 'Offline: night desk',
    events: ['OFFLINE'],
    notifyOnRecovery: false,
    scope: 'ALL',
    vesselTypes: [] as string[],
    minDurationMinutes: 0,
    recipients: ['ops-desk@fleet.local'],
    reminderMinutes: 60,
  },
  {
    name: 'Tug team: everything',
    events: ['OFFLINE', 'FAILOVER', 'DEGRADED'],
    notifyOnRecovery: true,
    scope: 'VESSEL_TYPES',
    vesselTypes: ['TUG'],
    minDurationMinutes: 0,
    recipients: ['tug-team@fleet.local'],
    reminderMinutes: null,
  },
  {
    name: 'Slow internet: fleet managers',
    events: ['DEGRADED'],
    notifyOnRecovery: true,
    scope: 'ALL',
    vesselTypes: [] as string[],
    minDurationMinutes: 15,
    recipients: ['fleet-managers@fleet.local', 'admin@demo.com'],
    reminderMinutes: null,
  },
] as const;

/** Story: this ferry is slow every evening 18:00–20:00 UTC. */
export const EVENING_SLOW_VESSEL = 'MV Sokhna Express';
/** Story: this dredger's delay slowly creeps up over the month. */
export const CREEPING_DELAY_VESSEL = 'Dredger Chennai Pride';
