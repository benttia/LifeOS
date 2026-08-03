import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the LifeOS workspace shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html lang="zh-CN">/i);
  assert.match(html, /LifeOS/);
  assert.match(html, /项目工作台 Demo/);
  assert.match(html, /今日工作台/);
  assert.match(html, /目标管理/);
  assert.match(html, /我的工作区/);
  assert.doesNotMatch(html, /Your site is taking shape|Building your site/);
});

test("includes complete creator and exam project workspaces", async () => {
  const [scenario, page, css, layout] = await Promise.all([
    readFile(new URL("../app/scenario-workspaces.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);

  for (const tab of [
    "创作总览", "选题与素材库", "爆款研究室", "写作室",
    "内容库", "发布记录", "数据中心", "周度分析",
    "战况总览", "阶段计划", "今日训练", "模块地图", "错题中心", "模考复盘",
  ]) {
    assert.match(scenario, new RegExp(tab));
  }

  assert.match(page, /ScenarioProjectWorkspace/);
  assert.match(page, /content-growth/);
  assert.match(page, /exam-2027/);
  assert.match(css, /\.scenario-dashboard-grid/);
  assert.match(css, /\.writing-layout/);
  assert.match(css, /\.module-map-grid/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(layout, /LifeOS · 项目工作台 Demo/);
});
