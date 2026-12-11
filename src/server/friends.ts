import "server-only";
import type { Tx } from "./db";

export async function makeFriends(tx: Tx, a: string, b: string) {
  await tx`insert into public.friendships (user_a, user_b)
           values (least(${a}::uuid, ${b}::uuid), greatest(${a}::uuid, ${b}::uuid)) on conflict do nothing`;
}
