import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/session";
import { isUuid } from "@/features/settings/fields";
import {
  businessFields,
  marketFields,
  exclusionFields,
  searchFields,
  settingsValues,
} from "@/features/settings/fields";
import { SettingsForm } from "./form";

export const dynamic = "force-dynamic";

const sections = [
  ["business", "Business"],
  ["targeting", "Targeting"],
  ["searches", "Saved searches"],
  ["integrations", "Integrations"],
  ["team", "Team"],
  ["notifications", "Notifications"],
  ["usage", "Usage"],
];
const card = "space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6";
const heading = "text-xl font-bold";

export default async function Settings({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const { workspaceId: workspace } = await params;
  if (!isUuid(workspace)) notFound();
  const settingsPath = "/app/" + workspace + "/settings";
  const { client: db, user } = await requireUser(settingsPath);
  const { data: active, error } = await db.from("workspaces").select("name").eq("id", workspace).maybeSingle();
  if (error) return <Unavailable />;
  if (!active) notFound();
  const [membership, profile, services, markets, exclusions, searches] =
    await Promise.all([
      db
        .from("memberships")
        .select("role")
        .eq("workspace_id", workspace)
        .eq("user_id", user.id)
        .maybeSingle(),
      db
        .from("business_profiles")
        .select("details")
        .eq("workspace_id", workspace)
        .maybeSingle(),
      db
        .from("service_offerings")
        .select("name")
        .eq("workspace_id", workspace)
        .order("name"),
      db
        .from("target_markets")
        .select("id,criteria")
        .eq("workspace_id", workspace)
        .order("id"),
      db
        .from("exclusions")
        .select("kind,value")
        .eq("workspace_id", workspace)
        .order("value"),
      db
        .from("saved_searches")
        .select("id,name,version,archived")
        .eq("workspace_id", workspace)
        .order("name"),
    ]);
  if (
    [membership, profile, services, markets, exclusions, searches].some(
      ({ error }) => error,
    ) ||
    !membership.data
  )
    return <Unavailable />;
  const readOnly = !["owner", "admin"].includes(membership.data.role);
  const { q, status } = await searchParams;
  const query = typeof q === "string" ? q : "";
  const visible = (searches.data ?? []).filter(
    ({ name, archived }) =>
      (status === "all" || archived === (status === "archived")) &&
      name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const snapshots = await Promise.all(
    visible.map(({ id, version }) =>
      db
        .from("search_versions")
        .select("criteria")
        .eq("workspace_id", workspace)
        .eq("search_id", id)
        .eq("version", version)
        .single(),
    ),
  );
  if (snapshots.some(({ error }) => error)) return <Unavailable />;
  const marketList = (markets.data ?? []).map(({ id, criteria }) => {
    const values = settingsValues(criteria);
    return {
      id,
      label: [values.city, values.region, values.country]
        .filter(Boolean)
        .join(", "),
    };
  });
  const props = { workspace, readOnly };
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-5 py-8 sm:py-12">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-semibold text-emerald-800">{active.name}</p>
          <h1 className="text-3xl font-bold">Workspace settings</h1>
        </div>
        <Link
          href="/app"
          className="rounded-md border border-slate-300 px-4 py-2 font-semibold"
        >
          Account and workspaces
        </Link>
      </header>
      <nav
        aria-label="Settings sections"
        className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-emerald-800"
      >
        {sections.map(([id, title]) => (
          <a key={id} href={"#" + id}>
            {title}
          </a>
        ))}
      </nav>
      {readOnly && <p>Your role has read-only access to these settings.</p>}
      <section className={card} aria-labelledby="checklist">
        <h2 id="checklist" className={heading}>
          Getting started
        </h2>
        <ul className="space-y-1">
          {[
            [
              "Complete the business profile",
              Boolean(profile.data),
              "business",
            ],
            ["Add a target market", marketList.length > 0, "targeting"],
            [
              "Save a search",
              (searches.data ?? []).some((search) => !search.archived),
              "searches",
            ],
          ].map(([label, done, id]) => (
            <li key={String(id)}>
              <a className="underline" href={"#" + id}>
                {label}
              </a>{" "}
              · {done ? "Done" : "To do"}
            </li>
          ))}
        </ul>
      </section>
      <section className={card} id="business">
        <h2 className={heading}>Business</h2>
        <SettingsForm
          {...props}
          key={workspace}
          operation="business"
          fields={businessFields}
          values={{
            language: "en",
            timezone: "UTC",
            ...settingsValues(profile.data?.details),
            services: services.data?.map(({ name }) => name) ?? [],
          }}
          button="Save business"
        />
      </section>
      <section className={card} id="targeting">
        <h2 className={heading}>Targeting</h2>
        <p>
          Radius is stored for compatible providers. Discovery providers are
          configured in a later phase.
        </p>
        {!marketList.length && <p>No target markets yet.</p>}
        {markets.data?.map(({ id, criteria }) => (
          <details className="border-b border-slate-200 pb-4" key={id}>
            <summary className="mb-3 cursor-pointer font-semibold">
              {marketList.find((market) => market.id === id)?.label}
            </summary>
            <SettingsForm
              {...props}
              operation="market"
              item={id}
              fields={marketFields}
              values={settingsValues(criteria)}
              button="Save market"
            />
          </details>
        ))}
        {!readOnly && (
          <details open={!marketList.length}>
            <summary className="mb-3 cursor-pointer font-semibold">
              Add a market
            </summary>
            <SettingsForm
              {...props}
              operation="market"
              fields={marketFields}
              values={{ limit: 50 }}
              button="Add market"
            />
          </details>
        )}
        <h3 className="font-bold">Workspace exclusions</h3>
        <SettingsForm
          {...props}
          operation="exclusions"
          fields={exclusionFields}
          button="Save exclusions"
          values={{
            domains:
              exclusions.data
                ?.filter(({ kind }) => kind === "domain")
                .map(({ value }) => value) ?? [],
            companies:
              exclusions.data
                ?.filter(({ kind }) => kind === "company")
                .map(({ value }) => value) ?? [],
          }}
        />
      </section>
      <section className={card} id="searches">
        <h2 className={heading}>Saved searches</h2>
        <p>
          Each save captures the current market criteria and exclusions in a new
          version.
        </p>
        <form
          action={settingsPath + "#searches"}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="text-sm font-medium">
            Search name
            <input
              className="block rounded-md border border-slate-300 px-3 py-2"
              name="q"
              defaultValue={query}
            />
          </label>
          <label className="text-sm font-medium">
            Status
            <select
              className="block rounded-md border border-slate-300 px-3 py-2"
              name="status"
              defaultValue={
                status === "all" || status === "archived" ? status : "active"
              }
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="all">All</option>
            </select>
          </label>
          <button className="rounded-md border border-slate-300 px-4 py-2">
            Filter
          </button>
        </form>
        {!visible.length && <p>No searches match this view.</p>}
        {visible.map(({ id, name, archived, version }, index) => {
          const snapshot = settingsValues(snapshots[index].data?.criteria);
          return (
            <details key={id} className="border-b border-slate-200 pb-4">
              <summary className="mb-3 cursor-pointer font-semibold">
                {name} · Version {version}
                {archived ? " · Archived" : ""}
              </summary>
              <SettingsForm
                {...props}
                readOnly={readOnly || archived}
                operation="search"
                item={id}
                fields={searchFields}
                values={{
                  name,
                  query: snapshot.query,
                  marketId: snapshot.marketId,
                }}
                markets={marketList}
                button="Save new version"
              />
              {!readOnly && (
                <div className="mt-3 flex flex-wrap gap-3">
                  <SettingsForm
                    {...props}
                    operation="duplicate"
                    item={id}
                    button="Duplicate"
                  />
                  {!archived && (
                    <SettingsForm
                      {...props}
                      operation="archive"
                      item={id}
                      button="Archive"
                    />
                  )}
                </div>
              )}
            </details>
          );
        })}
        {!readOnly &&
          (marketList.length ? (
            <details open={!searches.data?.length}>
              <summary className="mb-3 cursor-pointer font-semibold">
                Create a saved search
              </summary>
              <SettingsForm
                {...props}
                operation="search"
                fields={searchFields}
                markets={marketList}
                button="Save search"
              />
            </details>
          ) : (
            <p>Add a target market to create a saved search.</p>
          ))}
      </section>
      <section className={card} id="integrations">
        <h2 className={heading}>Integrations</h2>
        <p>
          Account and workspace storage use Supabase. Discovery, sending, and
          billing providers are pending setup.
        </p>
      </section>
      <section className={card} id="team">
        <h2 className={heading}>Team</h2>
        <Link className="underline" href={"/app/" + workspace}>
          Open team settings
        </Link>
      </section>
      <section className={card} id="notifications">
        <h2 className={heading}>Notifications</h2>
        <p>Notification preferences arrive with scheduled jobs.</p>
      </section>
      <section className={card} id="usage">
        <h2 className={heading}>Usage</h2>
        <p>Usage tracking will appear when discovery runs are available.</p>
      </section>
    </main>
  );
}

function Unavailable() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">Workspace settings unavailable</h1>
      <p>
        Check that the settings migration is applied and your workspace is
        accessible.
      </p>
      <a className="mr-4 underline" href="">
        Try again
      </a>
      <Link className="underline" href="/account">
        Return to account
      </Link>
    </main>
  );
}
