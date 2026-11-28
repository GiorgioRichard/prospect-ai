import { describe, expect, it } from "vitest";
import { addableRoles, memberRowActions } from "./member-permissions";

describe("ações de membros na interface", () => {
  it("papéis que cada ator pode adicionar", () => {
    expect(addableRoles("OWNER")).toEqual(["OWNER", "ADMIN", "MEMBER", "VIEWER"]);
    expect(addableRoles("ADMIN")).toEqual(["MEMBER", "VIEWER"]);
    expect(addableRoles("MEMBER")).toEqual([]);
    expect(addableRoles("VIEWER")).toEqual([]);
  });

  it("VIEWER só vê a opção de sair de si mesmo", () => {
    expect(memberRowActions({ actor: "VIEWER", actorId: "v", memberId: "v", memberRole: "VIEWER", ownerCount: 1 })).toEqual({
      roleOptions: [],
      canRemove: true,
    });
    expect(memberRowActions({ actor: "VIEWER", actorId: "v", memberId: "o", memberRole: "OWNER", ownerCount: 1 })).toEqual({
      roleOptions: [],
      canRemove: false,
    });
  });

  it("último OWNER não tem opções de rebaixar nem sair", () => {
    expect(memberRowActions({ actor: "OWNER", actorId: "o", memberId: "o", memberRole: "OWNER", ownerCount: 1 })).toEqual({
      roleOptions: [],
      canRemove: false,
    });
  });

  it("ADMIN alterna MEMBER/VIEWER e não mexe em OWNER", () => {
    expect(memberRowActions({ actor: "ADMIN", actorId: "a", memberId: "m", memberRole: "MEMBER", ownerCount: 1 })).toEqual({
      roleOptions: ["VIEWER"],
      canRemove: true,
    });
    expect(memberRowActions({ actor: "ADMIN", actorId: "a", memberId: "o", memberRole: "OWNER", ownerCount: 2 })).toEqual({
      roleOptions: [],
      canRemove: false,
    });
  });
});
