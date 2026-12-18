import { describe, expect, it } from "vitest";

import {
  maskWaitingRoomName,
  WAITING_ROOM_SERVICE_LABEL,
} from "../lib/waiting-room";

describe("sala de espera — minimização de PII", () => {
  it("abrevia o nome para primeiro nome e inicial do sobrenome", () => {
    expect(maskWaitingRoomName("Maria da Silva Costa")).toBe("Maria C.");
    expect(maskWaitingRoomName("João")).toBe("João");
    expect(maskWaitingRoomName("  Ana   Paula ")).toBe("Ana P.");
    expect(maskWaitingRoomName("")).toBe("Cliente");
  });

  it("não expõe o nome do procedimento na TV", () => {
    expect(WAITING_ROOM_SERVICE_LABEL).toBe("Atendimento");
  });
});
