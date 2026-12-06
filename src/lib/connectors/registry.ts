/** Registre des connecteurs actifs du pipeline de synchronisation (ordre d'exécution). */
import { sitadelConnector } from "./sitadel";
import { dvfConnector } from "./dvf";
import { dpeConnector } from "./ademe-dpe";
import { listingsPartnerConnector } from "./listings";
import type { Connector } from "./types";

export const CONNECTORS: Connector[] = [sitadelConnector, dvfConnector, dpeConnector, listingsPartnerConnector];
