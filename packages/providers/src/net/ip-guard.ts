import { BlockList, isIP } from "node:net";

/**
 * Faixas que nunca podem ser destino da auditoria (ADR-008, docs/SECURITY.md).
 * Inclui redes privadas, loopback, link-local (metadados de nuvem), CGNAT, documentação,
 * multicast/reservadas e, em IPv6, formas que embutem IPv4 (mapeado, NAT64, 6to4, Teredo).
 */
const BLOCKED = new BlockList();
const V4: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];
const V6: [string, number][] = [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
];
for (const [net, prefix] of V4) BLOCKED.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of V6) BLOCKED.addSubnet(net, prefix, "ipv6");

// IPv4 mapeado em IPv6 (::ffff:0:0/96) fica numa lista separada: o BlockList do Node trata essa
// faixa como equivalente a todo o IPv4, o que bloquearia IPv4 públicos se estivesse na lista principal.
const MAPPED_V4 = new BlockList();
MAPPED_V4.addSubnet("::ffff:0:0", 96, "ipv6");

/** true apenas para IP literal válido e público. */
export function isPublicAddress(address: string): boolean {
  const literal = address.replace(/^\[|\]$/g, "");
  const family = isIP(literal);
  if (family === 4) return !BLOCKED.check(literal, "ipv4");
  if (family === 6) {
    // Zona (fe80::1%eth0) só existe em endereços locais.
    if (literal.includes("%")) return false;
    if (MAPPED_V4.check(literal, "ipv6")) return false;
    return !BLOCKED.check(literal, "ipv6");
  }
  return false;
}
