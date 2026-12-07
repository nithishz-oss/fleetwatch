/** Plain-English names for enum values. Used by the web app and in emails. */

export const PROVIDER_LABEL = {
  STARLINK: 'Starlink',
  ONEWEB: 'OneWeb',
  MARLINK_VSAT: 'Marlink VSAT',
  SPEEDCAST_VSAT: 'Speedcast VSAT',
  INMARSAT_FBB: 'Inmarsat FBB',
  IRIDIUM_CERTUS: 'Iridium Certus',
};

export const TECHNOLOGY_LABEL = {
  LEO: 'Fast (e.g. Starlink)',
  GEO_VSAT: 'Medium (e.g. VSAT)',
  L_BAND: 'Slow (e.g. Inmarsat)',
};

export const TECHNOLOGY_SPEED_WORD = {
  LEO: 'fast',
  GEO_VSAT: 'medium',
  L_BAND: 'slow',
};

export const VESSEL_TYPE_LABEL = {
  CONTAINER_FEEDER: 'Container feeder',
  TUG: 'Tug',
  FERRY: 'Ferry',
  OFFSHORE_SUPPORT: 'Offshore support',
  TANKER: 'Tanker',
  DREDGER: 'Dredger',
};

export const ALERT_TYPE_LABEL = {
  OFFLINE: 'Offline',
  FAILOVER: 'Switched to backup',
  DEGRADED: 'Degraded',
};
