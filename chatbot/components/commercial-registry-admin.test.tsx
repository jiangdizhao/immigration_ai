import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CommercialRegistryAdmin } from "./commercial-registry-admin";
import { SiteLocaleProvider } from "./site-locale-provider";

test("registry editor starts fail-closed and shows bilingual maintenance copy", () => {
  const english = renderToStaticMarkup(
    <SiteLocaleProvider initialLocale="en">
      <CommercialRegistryAdmin />
    </SiteLocaleProvider>
  );
  assert.match(english, /Commercial registry maintenance/u);
  assert.match(
    english,
    /support preference does not create representation or a staff assignment/u
  );
  assert.match(english, /first-tier acknowledgement is not school receipt/u);
  assert.match(english, /all maintenance actions are disabled/u);
  assert.match(
    english,
    /<button[^>]*disabled=""[^>]*type="submit">Create metadata/u
  );
  assert.match(english, /Create metadata/u);
  assert.match(english, /Create partner organization/u);

  const chinese = renderToStaticMarkup(
    <SiteLocaleProvider initialLocale="zh-CN">
      <CommercialRegistryAdmin />
    </SiteLocaleProvider>
  );
  assert.match(chinese, /商业合作登记维护/u);
  assert.match(chinese, /服务器未提供可用授权/u);
  assert.match(chinese, /创建元数据/u);
});
