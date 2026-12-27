"use client";
import { useState } from "react";
import Link from "next/link";
import { Discovery, number, ResponseState } from "@/components/discovery";
import { useApi } from "@/lib/use-api";
import { Button, ButtonLink, Card, Empty, Segmented, fieldCls } from "@/components/ui";

type Item = {
  id: string;
  source: "posts" | "proofs";
  title: string;
  slug: string | null;
  kind: string;
  handle: string;
  excerpt: string;
  published: string;
  points: number | null;
  quality: number | null;
  linked: boolean;
  url: string;
};
const kinds = [
  { id: "all", label: "All" },
  { id: "posts", label: "Posts" },
  { id: "proofs", label: "Contributions" },
];
export default function Explore() {
  const [kind, setKind] = useState("all"),
    [sort, setSort] = useState("latest"),
    [term, setTerm] = useState(""),
    [q, setQ] = useState(""),
    [page, setPage] = useState(0);
  const query = new URLSearchParams({ kind, sort, q, offset: String(page * 12) }).toString();
  return (
    <Discovery
      title="Explore Rialo"
      subtitle="Read work from the community. Discover posts that passed the AI panel and contributions verified by a reviewer."
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Content"
          options={kinds}
          value={kind}
          onChange={(v) => {
            setKind(v);
            setPage(0);
            if (v === "proofs" && sort === "quality") setSort("latest");
          }}
        />
        <ButtonLink href="/contribute" variant="teal" arrow>
          Submit proof
        </ButtonLink>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(term.trim());
          setPage(0);
        }}
      >
        <input
          type="search"
          maxLength={80}
          aria-label="Search feed"
          placeholder="Search topics, posts or @creator"
          className={fieldCls + " h-10 min-w-0 flex-1 basis-36"}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            if (!e.target.value) {
              setQ("");
              setPage(0);
            }
          }}
        />
        <Button>Search</Button>
        <select
          aria-label="Order feed"
          className="rounded-full border border-line bg-surface px-4 py-2 text-sm"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            setPage(0);
          }}
        >
          <option value="latest">Latest</option>
          <option value="trending">Trending</option>
          {kind !== "proofs" && <option value="quality">Top quality</option>}
        </select>
      </form>
      {sort === "trending" && (
        <p className="text-sm text-muted">
          Trending favors recent work and high-scoring posts. Reviewed projects have no points and are ordered by recency.
        </p>
      )}
      <Results query={query} key={query} page={page} move={setPage} />
    </Discovery>
  );
}

function Results({ query, page, move }: { query: string; page: number; move: (n: number) => void }) {
  const state = useApi<{ items: Item[]; more: boolean }>("/v1/explore?" + query);
  const d = state.data;
  if (!d) return <ResponseState {...state} />;
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {d.items.map((item) => (
          <Card as="article" className="flex min-w-0 flex-col" key={item.source + item.id}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span className="rounded-full bg-teal/10 px-3 py-1 font-medium text-teal">
                {item.source === "posts" ? "AI scored" : item.kind + " · Reviewed"}
              </span>
              <time dateTime={item.published}>{new Date(item.published).toLocaleDateString("en-US", { dateStyle: "medium" })}</time>
            </div>
            <h2 className="mt-5 break-words text-xl font-semibold leading-tight">
              {item.slug ? <Link href={"/campaigns/" + item.slug}>{item.title}</Link> : item.title}
            </h2>
            <p className="mt-2 text-sm">
              {item.linked ? (
                <Link className="hover:underline" href={"/u/" + item.handle}>
                  @{item.handle}
                </Link>
              ) : (
                "@" + item.handle
              )}
            </p>
            <p className="my-5 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted">{item.excerpt}</p>
            <div className="flex flex-wrap justify-between gap-3 border-t border-line pt-4 text-sm">
              <span>
                {item.points !== null ? number(item.points) + " pts · Quality " + item.quality + "%" : new URL(item.url).hostname}
              </span>
              <a className="font-semibold text-teal" target="_blank" rel="noopener noreferrer nofollow ugc" href={item.url}>
                {item.slug ? "Read on X" : "View evidence"} ↗
              </a>
            </div>
          </Card>
        ))}
      </div>
      {!d.items.length && (
        <Card>
          <Empty title="No matching work yet" action={<ButtonLink href="/campaigns">View open campaigns</ButtonLink>}>
            Try a different search or share a project. Only reviewed work and verified live scores appear here.
          </Empty>
        </Card>
      )}
      {(page > 0 || d.more) && (
        <div className="flex items-center justify-center gap-4">
          <Button variant="secondary" disabled={!page} onClick={() => move(page - 1)}>
            Previous
          </Button>
          <span>{page + 1}</span>
          <Button variant="secondary" disabled={!d.more} onClick={() => move(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </>
  );
}
