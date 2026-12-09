import Dexie, { type EntityTable } from "dexie";
import type { InstrumentSpec } from "@/modules/instruments/domain/instruments";
import type { AppSettings, BacktestSession } from "@/modules/sessions/domain/types";
import type { Attachment, Trade } from "@/modules/trades/domain/types";

/** All data lives in this browser profile's IndexedDB. Version history of the schema is kept here. */
export class BacktestJournalDB extends Dexie {
  sessions!: EntityTable<BacktestSession, "id">;
  trades!: EntityTable<Trade, "id">;
  attachments!: EntityTable<Attachment, "id">;
  instruments!: EntityTable<InstrumentSpec, "symbol">;
  settings!: EntityTable<AppSettings, "id">;

  constructor() {
    super("backtest-journal");
    this.version(1).stores({
      sessions: "id, status, createdAt, updatedAt",
      trades: "id, sessionId, symbol, entryTime, setup, [sessionId+tradeNumber]",
      attachments: "id, tradeId",
      instruments: "symbol",
      settings: "id",
    });
  }
}

export const db = new BacktestJournalDB();
