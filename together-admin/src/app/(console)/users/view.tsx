"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoaderCircle, Search, Users } from "lucide-react";
import { ago, date, initials, qs, until, useApi } from "@/lib/client";
import type { UserList } from "@/lib/types";
import { Badge, Card, Empty, ErrorState, Pager, SkeletonRows, UserStatus } from "@/components/ui";
import { useDebounced } from "@/components/hooks";

export function UsersView() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [plan, setPlan] = useState("all");
  const [joined, setJoined] = useState("all");
  const [sort, setSort] = useState("created_desc");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q.trim());
  const { data, error, mutate, isValidating } = useApi<UserList>(`/api/users${qs({ q: dq, status, plan, joined, sort, page })}`);
  const set = (fn: (v: string) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => {
    fn(e.target.value);
    setPage(1);
  };

  return (
    <Card pad={false}>
      <div className="filters" style={{ padding: "16px 20px" }}>
        <label className="search">
          <Search size={15} aria-hidden />
          <input
            className="input"
            type="search"
            placeholder="Search by username, e-mail or user ID"
            aria-label="Search users"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            maxLength={200}
            data-testid="user-search"
          />
        </label>
        <select className="select" aria-label="Status" value={status} onChange={set(setStatus)} data-testid="filter-status">
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="banned">Banned</option>
          <option value="deleted">Deleted</option>
        </select>
        <select className="select" aria-label="Subscription" value={plan} onChange={set(setPlan)}>
          <option value="all">All plans</option>
          <option value="free">Free</option>
          <option value="premium">Premium</option>
          <option value="legacy">Plus / Master (earlier)</option>
        </select>
        <select className="select" aria-label="Registered" value={joined} onChange={set(setJoined)}>
          <option value="all">Any registration date</option>
          <option value="today">Registered today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
        </select>
        <select className="select" aria-label="Sort" value={sort} onChange={set(setSort)}>
          <option value="created_desc">Newest first</option>
          <option value="created_asc">Oldest first</option>
          <option value="active_desc">Recently active</option>
          <option value="name_asc">Username A–Z</option>
        </select>
        {isValidating && <LoaderCircle size={16} className="icon-loading" aria-label="Loading" />}
      </div>

      {error && !data ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : !data ? (
        <SkeletonRows rows={10} />
      ) : data.users.length === 0 ? (
        <Empty icon={<Users size={28} />} title="No members match" text={dq ? "Try another name, e-mail or ID." : "Change the filters to see more members."} />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table" data-testid="users-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>User ID</th>
                  <th>Status</th>
                  <th>Plan</th>
                  <th>Registered</th>
                  <th>Last active</th>
                  <th className="num">Moderation</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id} className="clickable" onClick={() => router.push(`/users/${u.id}`)}>
                    <td>
                      <div className="user-cell">
                        <span className="avatar" aria-hidden>
                          {initials(u.username ?? u.email)}
                        </span>
                        <div>
                          <b>
                            <Link href={`/users/${u.id}`} onClick={(e) => e.stopPropagation()}>
                              {u.username ?? "No profile"}
                            </Link>
                          </b>
                          <span>{u.email}</span>
                        </div>
                      </div>
                    </td>
                    <td className="mono faint" title={u.id}>
                      {u.id.slice(0, 8)}
                    </td>
                    <td>
                      <UserStatus status={u.status} />
                      {u.status === "suspended" && u.suspended_until && <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>{until(u.suspended_until)}</div>}
                    </td>
                    <td>
                      <Badge tone={u.plan === "free" ? "neutral" : "info"}>{u.plan}</Badge>
                    </td>
                    <td className="muted">{date(u.created_at)}</td>
                    <td className="muted">{u.last_active_at ? ago(u.last_active_at) : "Never"}</td>
                    <td className="num">{u.moderation_count || <span className="faint">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
