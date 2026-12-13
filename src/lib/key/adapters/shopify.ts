/**
 * Shopify Admin GraphQL adapter for The Key.
 * REAL: when SHOPIFY_STORE_DOMAIN + (SHOPIFY_CLIENT_ID/_SECRET or SHOPIFY_ADMIN_TOKEN) are set
 * (see src/lib/shopify-auth.ts). MOCK otherwise.
 *
 *  - create the creator's discount code and per-post codes (10% off, per-post expiry)
 *  - deactivate a code (disable / rotate / a creator ending a post's link) and turn it back on
 *  - create the gift-box / scent draft order, and update it if the scent or address changes before it ships
 *  - create the $0 mini draft order for an approved Ulta receipt (never completed here)
 *  - issue store credit
 *
 * The request builders and response parsers are pure and unit tested with
 * fixtures (tests/key-adapters.test.ts). The network is never tested.
 */
import { KEY_CONFIG } from "../config";
import { centsToDecimal } from "../money";
import { normalizeShopDomain, shopifyConfigured, shopifyStoreDomain, withShopifyToken } from "../../shopify-auth";
import { keyMockMode, timedFetch } from "./mode";

export interface GqlRequest {
  query: string;
  variables: Record<string, unknown>;
}

export interface ShipTo {
  name?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  province?: string | null;
  zip?: string | null;
  country?: string | null;
}

/* ------------------------------------------------------------ discount codes */

export interface DiscountInput {
  code: string;
  /** 0.1 = 10% off. */
  percentOff: number;
  startsAt: Date;
  /** Per-post codes end 30 days after creation; null = no end. */
  endsAt: Date | null;
  title?: string;
}

export function discountCreateRequest(d: DiscountInput): GqlRequest {
  return {
    query: `mutation KeyDiscountCreate($basicCodeDiscount: DiscountCodeBasicInput!) {
  discountCodeBasicCreate(basicCodeDiscount: $basicCodeDiscount) {
    codeDiscountNode { id }
    userErrors { field code message }
  }
}`,
    variables: {
      basicCodeDiscount: {
        title: d.title ?? `The Key · ${d.code}`,
        code: d.code,
        startsAt: d.startsAt.toISOString(),
        endsAt: d.endsAt ? d.endsAt.toISOString() : null,
        customerSelection: { all: true },
        customerGets: { value: { percentage: d.percentOff }, items: { all: true } },
        appliesOncePerCustomer: false,
        combinesWith: { shippingDiscounts: true, orderDiscounts: false, productDiscounts: false },
      },
    },
  };
}

export function discountDeactivateRequest(id: string): GqlRequest {
  return {
    query: `mutation KeyDiscountDeactivate($id: ID!) {
  discountCodeDeactivate(id: $id) {
    codeDiscountNode { id }
    userErrors { field code message }
  }
}`,
    variables: { id },
  };
}

/** Turn a deactivated code back on (a creator's "Turn back on" in My posts). */
export function discountActivateRequest(id: string): GqlRequest {
  return {
    query: `mutation KeyDiscountActivate($id: ID!) {
  discountCodeActivate(id: $id) {
    codeDiscountNode { id }
    userErrors { field code message }
  }
}`,
    variables: { id },
  };
}

/** Shopify clears a code's end date when it is activated again, so a per-post code's end date is put back. */
export function discountEndsAtRequest(id: string, endsAt: Date): GqlRequest {
  return {
    query: `mutation KeyDiscountEndsAt($id: ID!, $basicCodeDiscount: DiscountCodeBasicInput!) {
  discountCodeBasicUpdate(id: $id, basicCodeDiscount: $basicCodeDiscount) {
    codeDiscountNode { id }
    userErrors { field code message }
  }
}`,
    variables: { id, basicCodeDiscount: { endsAt: endsAt.toISOString() } },
  };
}

type UserError = { field?: string[] | null; code?: string | null; message: string };

export interface ParsedMutation {
  ok: boolean;
  id: string | null;
  message: string;
  /** The code already exists in Shopify — safe to treat as created. */
  alreadyExists?: boolean;
}

function topErrors(json: unknown): string | null {
  const errs = (json as { errors?: Array<{ message?: string }> | string } | null)?.errors;
  if (!errs) return null;
  return typeof errs === "string" ? errs : errs.map((e) => e.message ?? "error").join("; ");
}

function payloadOf<T>(json: unknown, key: string): T | null {
  return ((json as { data?: Record<string, unknown> } | null)?.data?.[key] as T | undefined) ?? null;
}

export function parseDiscountMutation(json: unknown, key: "discountCodeBasicCreate" | "discountCodeDeactivate" | "discountCodeActivate" | "discountCodeBasicUpdate"): ParsedMutation {
  const top = topErrors(json);
  if (top) return { ok: false, id: null, message: top };
  const p = payloadOf<{ codeDiscountNode?: { id?: string } | null; userErrors?: UserError[] }>(json, key);
  if (!p) return { ok: false, id: null, message: "Empty response from Shopify." };
  const errs = p.userErrors ?? [];
  if (errs.length) {
    const taken = errs.some((e) => e.code === "TAKEN" || /must be unique|already been taken/i.test(e.message));
    return { ok: false, id: null, message: errs.map((e) => e.message).join("; "), alreadyExists: taken };
  }
  const id = p.codeDiscountNode?.id ?? null;
  return { ok: Boolean(id), id, message: id ? "ok" : "Shopify returned no discount id." };
}

/* ------------------------------------------------ the trial's one-time 50% code */

export interface TrialDiscountInput {
  code: string;
  email: string;
  name?: string | null;
  /** 0.5 = 50% off. */
  percentOff: number;
  startsAt: Date;
  endsAt: Date;
  /** Shopify collection GID the code is limited to (the full-size bottles); null = any product. */
  collectionId?: string | null;
  /** Fixed amount off one item, in cents. When set it wins over percentOff. */
  amountOffCents?: number | null;
}

/**
 * The trial's code: one use in total, once per customer, for this person
 * only (their Shopify customer, found or made by email) when the customer
 * could be set; otherwise still one use in total. Ends after 30 days.
 */
export function trialDiscountCreateRequest(d: TrialDiscountInput, customerId: string | null): GqlRequest {
  return {
    query: `mutation KeyTrialDiscountCreate($basicCodeDiscount: DiscountCodeBasicInput!) {
  discountCodeBasicCreate(basicCodeDiscount: $basicCodeDiscount) {
    codeDiscountNode { id }
    userErrors { field code message }
  }
}`,
    variables: {
      basicCodeDiscount: {
        title: `The Key trial · ${d.code} · ${d.email}`.slice(0, 255),
        code: d.code,
        startsAt: d.startsAt.toISOString(),
        endsAt: d.endsAt.toISOString(),
        customerSelection: customerId ? { customers: { add: [customerId] } } : { all: true },
        // DAVID'S DECISION (Dec 8 2026): a fixed amount off ONE bottle (appliesOnEachItem false = once per order), not a % off the whole cart.
        customerGets: d.amountOffCents
          ? { value: { discountAmount: { amount: (d.amountOffCents / 100).toFixed(2), appliesOnEachItem: false } }, items: d.collectionId ? { collections: { add: [d.collectionId] } } : { all: true } }
          : { value: { percentage: d.percentOff }, items: d.collectionId ? { collections: { add: [d.collectionId] } } : { all: true } },
        usageLimit: 1,
        appliesOncePerCustomer: true,
        combinesWith: { shippingDiscounts: true, orderDiscounts: false, productDiscounts: false },
      },
    },
  };
}

/**
 * Point an existing trial code at another customer (the applicant's email had a typo). The code,
 * its amount, its one use and its end date stay as they are.
 */
export function trialDiscountRetargetRequest(discountId: string, code: string, email: string, addCustomerId: string, removeCustomerId: string | null): GqlRequest {
  return {
    query: `mutation KeyTrialDiscountRetarget($id: ID!, $basicCodeDiscount: DiscountCodeBasicInput!) {
  discountCodeBasicUpdate(id: $id, basicCodeDiscount: $basicCodeDiscount) {
    codeDiscountNode { id }
    userErrors { field code message }
  }
}`,
    variables: {
      id: discountId,
      basicCodeDiscount: {
        title: `The Key trial · ${code} · ${email}`.slice(0, 255),
        customerSelection: { customers: { add: [addCustomerId], ...(removeCustomerId && removeCustomerId !== addCustomerId ? { remove: [removeCustomerId] } : {}) } },
      },
    },
  };
}

/* ------------------------------------------------------------ gift box order */

export interface GiftBoxInput {
  email: string | null;
  shipTo: ShipTo;
  memberNo: number;
  handle: string | null;
  /** Shopify variant GID for the LBH TRAVELER GIFT BOX (KEY_GIFT_BOX_VARIANT_ID). Without it a custom $0 line is used. */
  variantId?: string | null;
  /**
   * Send this instead of the gift box: the scent a creator picked ("Pick your
   * scent"). `variantId` is the scent's own Shopify variant if David saved one
   * in the Back Room; without it a custom $0 line with the title is used. The
   * gift box variant (KEY_GIFT_BOX_VARIANT_ID) is never used for a scent.
   */
  item?: { title: string; variantId?: string | null } | null;
}

function splitName(name: string | null | undefined): { firstName: string; lastName: string } {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: "Creator", lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

function variantGid(v: string): string {
  return v.startsWith("gid://") ? v : `gid://shopify/ProductVariant/${v}`;
}

const US_STATE_CODES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
  pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT",
  vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "puerto rico": "PR",
};

/** "ca" / "CA" / "California" → "CA"; anything else → null. */
export function toProvinceCode(province: string): string | null {
  const p = province.trim();
  if (!p) return null;
  if (/^[a-z]{2}$/i.test(p)) return p.toUpperCase();
  return US_STATE_CODES[p.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ")] ?? null;
}

/** The parts of a gift-box / scent draft order, shared by the create and the update. */
function giftBoxDraftParts(g: GiftBoxInput) {
  const { firstName, lastName } = splitName(g.shipTo.name);
  const province = (g.shipTo.province ?? "").trim();
  const variant = g.item ? g.item.variantId : g.variantId;
  const title = g.item ? g.item.title : KEY_CONFIG.giftBox.productTitle;
  // DraftOrderLineItemInput has no `originalUnitPrice` (removed from the Admin API): a custom line takes originalUnitPriceWithCurrency.
  const lineItem = variant
    ? { variantId: variantGid(variant), quantity: 1 }
    : { title, quantity: 1, originalUnitPriceWithCurrency: { amount: "0.00", currencyCode: KEY_CONFIG.payouts.currency }, requiresShipping: true };
  const provinceCode = toProvinceCode(province);
  return {
    note: `The Key · ${g.item ? title : `${KEY_CONFIG.giftBox.productTitle} (${KEY_CONFIG.giftBox.contents})`} for member No. ${String(g.memberNo).padStart(4, "0")}${g.handle ? ` · @${g.handle}` : ""}`,
    tags: ["the-key", g.item ? "creator-scent" : "gift-box"],
    lineItems: [lineItem],
    appliedDiscount: { title: "Creator gift", value: 100, valueType: "PERCENTAGE" },
    shippingAddress: {
      firstName,
      lastName,
      address1: g.shipTo.address1 ?? "",
      address2: g.shipTo.address2 ?? "",
      city: g.shipTo.city ?? "",
      // MailingAddressInput.province is deprecated: a spelled-out US state is sent as its code; anything unknown keeps the old field so the address isn't lost.
      ...(provinceCode ? { provinceCode } : province ? { province } : {}),
      zip: g.shipTo.zip ?? "",
      countryCode: ((g.shipTo.country ?? "US").trim().toUpperCase() || "US").slice(0, 2),
    },
  };
}

export function giftBoxDraftOrderRequest(g: GiftBoxInput): GqlRequest {
  const p = giftBoxDraftParts(g);
  return {
    query: `mutation KeyGiftBoxDraftOrder($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) {
    draftOrder { id name }
    userErrors { field message }
  }
}`,
    variables: {
      input: {
        ...(g.email ? { email: g.email } : {}),
        note: p.note,
        tags: p.tags,
        lineItems: p.lineItems,
        appliedDiscount: p.appliedDiscount,
        shippingAddress: p.shippingAddress,
      },
    },
  };
}

/** What changed on a request after its draft order was made. */
export type DraftChange = "scent" | "address";

/**
 * Keep an existing draft order in step with its request (draftOrderUpdate, write_draft_orders).
 *  - address: only the shipping address is sent, so anything the team added in Shopify stays.
 *  - scent: the line items (Shopify replaces the whole list with what is sent), the note and the
 *    100% gift discount, plus the current address.
 * The draft is never completed here.
 */
export function giftBoxDraftOrderUpdateRequest(draftOrderId: string, g: GiftBoxInput, change: DraftChange): GqlRequest {
  const p = giftBoxDraftParts(g);
  return {
    query: `mutation KeyGiftBoxDraftOrderUpdate($id: ID!, $input: DraftOrderInput!) {
  draftOrderUpdate(id: $id, input: $input) {
    draftOrder { id name }
    userErrors { field message }
  }
}`,
    variables: {
      id: draftOrderId,
      input: change === "scent" ? { note: p.note, lineItems: p.lineItems, appliedDiscount: p.appliedDiscount, shippingAddress: p.shippingAddress } : { shippingAddress: p.shippingAddress },
    },
  };
}

export function parseDraftOrder(json: unknown, key: "draftOrderCreate" | "draftOrderUpdate" = "draftOrderCreate"): ParsedMutation & { name: string | null } {
  const top = topErrors(json);
  if (top) return { ok: false, id: null, name: null, message: top };
  const p = payloadOf<{ draftOrder?: { id?: string; name?: string } | null; userErrors?: UserError[] }>(json, key);
  if (!p) return { ok: false, id: null, name: null, message: "Empty response from Shopify." };
  if (p.userErrors?.length) return { ok: false, id: null, name: null, message: p.userErrors.map((e) => e.message).join("; ") };
  const id = p.draftOrder?.id ?? null;
  return { ok: Boolean(id), id, name: p.draftOrder?.name ?? null, message: id ? "ok" : "Shopify returned no draft order." };
}

export function parseDraftOrderUpdate(json: unknown): ParsedMutation & { name: string | null } {
  return parseDraftOrder(json, "draftOrderUpdate");
}

/**
 * Turn a free draft order into a real order (draftOrderComplete, write_draft_orders), so it lands in
 * Orders for the warehouse and never sits in Drafts (David, Dec 12 2026). The draft is $0 (100% gift
 * discount), so Shopify marks the order paid.
 */
export function draftOrderCompleteRequest(draftOrderId: string): GqlRequest {
  return {
    query: `mutation KeyDraftOrderComplete($id: ID!) {
  draftOrderComplete(id: $id) {
    draftOrder { id order { id name } }
    userErrors { field message }
  }
}`,
    variables: { id: draftOrderId },
  };
}

/** `id` / `name` are the ORDER's (e.g. "#49313"), not the draft's. */
export function parseDraftOrderComplete(json: unknown): ParsedMutation & { name: string | null } {
  const top = topErrors(json);
  if (top) return { ok: false, id: null, name: null, message: top };
  const p = payloadOf<{ draftOrder?: { id?: string; order?: { id?: string; name?: string } | null } | null; userErrors?: UserError[] }>(json, "draftOrderComplete");
  if (!p) return { ok: false, id: null, name: null, message: "Empty response from Shopify." };
  if (p.userErrors?.length) return { ok: false, id: null, name: null, message: p.userErrors.map((e) => e.message).join("; ") };
  const order = p.draftOrder?.order ?? null;
  const ok = Boolean(order?.id && order?.name);
  return { ok, id: order?.id ?? null, name: order?.name ?? null, message: ok ? "ok" : "Shopify returned no order." };
}

/** Shopify names a draft "#D123"; anything else in the name column is a placed order ("#49313"). */
export function isOrderName(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  return Boolean(n) && !/^#?D\d/i.test(n);
}

/* ------------------------------------------------------- Ulta receipt mini */

export interface MiniDraftInput {
  /** The shopper's email: the draft order's customer email (Shopify checkout collects the address). */
  email: string;
  /** The mini they picked ("Rocket Man"). */
  mini: string;
  /** Its Shopify variant GID (KEY_CONFIG.receipts.miniVariants). Without one a custom $0 line with the mini's name is used. */
  variantId?: string | null;
  receiptId: string;
  /** The creator's link word, for the note. */
  word: string | null;
}

/**
 * The $0 draft order an approved Ulta receipt gets: the mini at 100% off, free
 * shipping, tagged and noted with the receipt and the creator. No address: the
 * shopper adds it at Shopify checkout (Shop Pay fills it in). Never completed here.
 */
export function miniDraftOrderRequest(m: MiniDraftInput): GqlRequest {
  const free = { title: "Free mini · Ulta receipt", value: 100, valueType: "PERCENTAGE" };
  const zero = { amount: "0.00", currencyCode: KEY_CONFIG.payouts.currency };
  const line = m.variantId
    ? { variantId: variantGid(m.variantId), quantity: 1, appliedDiscount: free }
    : { title: `${m.mini} mini`, quantity: 1, originalUnitPriceWithCurrency: zero, requiresShipping: true, appliedDiscount: free };
  return {
    query: `mutation KeyMiniDraftOrder($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) {
    draftOrder { id name invoiceUrl }
    userErrors { field message }
  }
}`,
    variables: {
      input: {
        email: m.email,
        note: `The Key · free ${m.mini} mini for an Ulta receipt · receipt ${m.receiptId}${m.word ? ` · creator /${m.word}` : ""}`,
        tags: [...KEY_CONFIG.receipts.miniDraftTags],
        lineItems: [line],
        shippingLine: { title: "Free shipping", priceWithCurrency: zero },
      },
    },
  };
}

export function parseMiniDraftOrder(json: unknown): ParsedMutation & { name: string | null; invoiceUrl: string | null } {
  const top = topErrors(json);
  if (top) return { ok: false, id: null, name: null, invoiceUrl: null, message: top };
  const p = payloadOf<{ draftOrder?: { id?: string; name?: string; invoiceUrl?: string } | null; userErrors?: UserError[] }>(json, "draftOrderCreate");
  if (!p) return { ok: false, id: null, name: null, invoiceUrl: null, message: "Empty response from Shopify." };
  if (p.userErrors?.length) return { ok: false, id: null, name: null, invoiceUrl: null, message: p.userErrors.map((e) => e.message).join("; ") };
  const id = p.draftOrder?.id ?? null;
  const invoiceUrl = p.draftOrder?.invoiceUrl ?? null;
  return { ok: Boolean(id && invoiceUrl), id, name: p.draftOrder?.name ?? null, invoiceUrl, message: !id ? "Shopify returned no draft order." : invoiceUrl ? "ok" : "Shopify returned no checkout link." };
}

/* -------------------------------------------------------------- store credit */

export function customerLookupRequest(email: string): GqlRequest {
  return {
    query: `query KeyCustomerByEmail($q: String!) { customers(first: 1, query: $q) { nodes { id email } } }`,
    variables: { q: `email:"${email.replace(/["\\]/g, "")}"` },
  };
}

export function parseCustomerLookup(json: unknown): string | null {
  const nodes = payloadOf<{ nodes?: Array<{ id?: string }> }>(json, "customers")?.nodes ?? [];
  return nodes[0]?.id ?? null;
}

export function customerCreateRequest(email: string, name?: string | null): GqlRequest {
  const { firstName, lastName } = splitName(name);
  return {
    query: `mutation KeyCustomerCreate($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }`,
    variables: { input: { email, ...(name ? { firstName, lastName } : {}), tags: ["the-key"] } },
  };
}

export function parseCustomerCreate(json: unknown): ParsedMutation {
  const top = topErrors(json);
  if (top) return { ok: false, id: null, message: top };
  const p = payloadOf<{ customer?: { id?: string } | null; userErrors?: UserError[] }>(json, "customerCreate");
  if (p?.userErrors?.length) return { ok: false, id: null, message: p.userErrors.map((e) => e.message).join("; ") };
  const id = p?.customer?.id ?? null;
  return { ok: Boolean(id), id, message: id ? "ok" : "Shopify returned no customer." };
}

export function storeCreditRequest(customerId: string, cents: number, currency: string = KEY_CONFIG.payouts.currency): GqlRequest {
  return {
    query: `mutation KeyStoreCredit($id: ID!, $creditInput: StoreCreditAccountCreditInput!) {
  storeCreditAccountCredit(id: $id, creditInput: $creditInput) {
    storeCreditAccountTransaction { amount { amount currencyCode } account { id balance { amount currencyCode } } }
    userErrors { field code message }
  }
}`,
    variables: { id: customerId, creditInput: { creditAmount: { amount: centsToDecimal(cents), currencyCode: currency } } },
  };
}

export function parseStoreCredit(json: unknown): ParsedMutation {
  const top = topErrors(json);
  if (top) return { ok: false, id: null, message: top };
  const p = payloadOf<{ storeCreditAccountTransaction?: { account?: { id?: string } } | null; userErrors?: UserError[] }>(json, "storeCreditAccountCredit");
  if (!p) return { ok: false, id: null, message: "Empty response from Shopify." };
  if (p.userErrors?.length) return { ok: false, id: null, message: p.userErrors.map((e) => e.message).join("; ") };
  const id = p.storeCreditAccountTransaction?.account?.id ?? null;
  return { ok: Boolean(id), id, message: id ? "ok" : "Shopify returned no store credit account." };
}

/* --------------------------------------------------------- find a code by text */

/** Look a discount code up by its text (to adopt one that already exists instead of making a duplicate). */
export function discountByCodeRequest(code: string): GqlRequest {
  return {
    query: `query KeyDiscountByCode($code: String!) {
  codeDiscountNodeByCode(code: $code) {
    id
    codeDiscount {
      ... on DiscountCodeBasic { title }
      ... on DiscountCodeBxgy { title }
      ... on DiscountCodeFreeShipping { title }
      ... on DiscountCodeApp { title }
    }
  }
}`,
    variables: { code },
  };
}

export interface FoundDiscount {
  ok: boolean;
  /** null = no such code in Shopify (when ok). */
  id: string | null;
  title: string | null;
  message: string;
}

export function parseDiscountByCode(json: unknown): FoundDiscount {
  const top = topErrors(json);
  if (top) return { ok: false, id: null, title: null, message: top };
  const data = (json as { data?: Record<string, unknown> } | null)?.data;
  if (!data || !("codeDiscountNodeByCode" in data)) return { ok: false, id: null, title: null, message: "Empty response from Shopify." };
  const node = data.codeDiscountNodeByCode as { id?: string; codeDiscount?: { title?: string } | null } | null;
  if (!node?.id) return { ok: true, id: null, title: null, message: "Not in Shopify." };
  return { ok: true, id: node.id, title: node.codeDiscount?.title ?? null, message: "ok" };
}

/** REAL only: find a discount by its code text. Callers must check `keyShopify().live` first. */
export async function findDiscountByCode(code: string): Promise<FoundDiscount> {
  try {
    return parseDiscountByCode(await gql(discountByCodeRequest(code)));
  } catch (e) {
    return { ok: false, id: null, title: null, message: e instanceof Error ? e.message : "Shopify call failed." };
  }
}

/* ------------------------------------------------- new customer (read only) */

/** "123" or "gid://shopify/Order/123" → the Admin GraphQL id. */
export function orderGid(orderId: string | number): string {
  const v = String(orderId).trim();
  return v.startsWith("gid://") ? v : `gid://shopify/Order/${v.replace(/\D/g, "")}`;
}

/**
 * Read only: the order's customer, their order count and their EARLIEST order.
 * "Was this their first order?" is then true for good, whenever it is asked
 * (see newCustomerFromLookup in invite-bonus.ts). Nothing is written.
 */
export function orderCustomerHistoryRequest(orderId: string | number): GqlRequest {
  return {
    query: `query KeyOrderCustomerHistory($id: ID!) {
  order(id: $id) {
    id
    customer {
      id
      numberOfOrders
      orders(first: 1, sortKey: CREATED_AT) { nodes { id } }
    }
  }
}`,
    variables: { id: orderGid(orderId) },
  };
}

export interface OrderCustomerHistory {
  ok: boolean;
  /** No customer on the order (or the order was not found). */
  hasCustomer: boolean;
  numberOfOrders: string | number | null;
  firstOrderId: string | null;
  message: string;
}

export function parseOrderCustomerHistory(json: unknown): OrderCustomerHistory {
  const top = topErrors(json);
  if (top) return { ok: false, hasCustomer: false, numberOfOrders: null, firstOrderId: null, message: top };
  const order = payloadOf<{ customer?: { numberOfOrders?: string | number | null; orders?: { nodes?: Array<{ id?: string }> } } | null }>(json, "order");
  if (!order) return { ok: false, hasCustomer: false, numberOfOrders: null, firstOrderId: null, message: "Order not found in Shopify." };
  const c = order.customer ?? null;
  if (!c) return { ok: true, hasCustomer: false, numberOfOrders: null, firstOrderId: null, message: "The order has no customer." };
  return { ok: true, hasCustomer: true, numberOfOrders: c.numberOfOrders ?? null, firstOrderId: c.orders?.nodes?.[0]?.id ?? null, message: "ok" };
}

/* ---------------------------------------------------------------- adapter */

export interface AdapterResult {
  ok: boolean;
  /** Provider id / reference, when there is one. */
  ref: string | null;
  message: string;
  mock: boolean;
}

export interface KeyShopifyAdapter {
  readonly live: boolean;
  createDiscountCode(d: DiscountInput): Promise<AdapterResult>;
  deactivateDiscountCode(discountId: string): Promise<AdapterResult>;
  /** Undo a deactivate; `endsAt` is the code's own end date (null = none), restored after the activate. */
  reactivateDiscountCode(discountId: string, endsAt: Date | null): Promise<AdapterResult>;
  createGiftBoxDraftOrder(g: GiftBoxInput): Promise<AdapterResult & { name: string | null }>;
  /** Bring an existing draft order in step after the scent or the address changed (only before it is placed as an order). */
  updateGiftBoxDraftOrder(draftOrderId: string, g: GiftBoxInput, change: DraftChange): Promise<AdapterResult & { name: string | null }>;
  /** Place a free draft order as a real order. `ref` / `name` = the order's id and name ("#49313"). */
  completeGiftBoxDraftOrder(draftOrderId: string): Promise<AdapterResult & { name: string | null }>;
  /** The $0 mini draft order for an approved Ulta receipt. `invoiceUrl` is the checkout link the shopper gets. */
  createMiniDraftOrder(m: MiniDraftInput): Promise<AdapterResult & { name: string | null; invoiceUrl: string | null }>;
  issueStoreCredit(input: { email: string; name?: string | null; cents: number }): Promise<AdapterResult>;
  /** The trial's one-time 50% code. `ref` = the Shopify discount id. `tiedToEmail` false = one use in total, but not limited to their email. */
  createTrialDiscount(d: TrialDiscountInput): Promise<AdapterResult & { tiedToEmail: boolean }>;
  /** A trial code made for a mistyped email: tie it to the corrected email's customer instead. `ref` = the discount id. */
  retargetTrialDiscount(input: { discountId: string; code: string; oldEmail: string; newEmail: string; name?: string | null }): Promise<AdapterResult & { tiedToEmail: boolean }>;
  /** Read only: the order's customer history, to tell a brand-new customer from a repeat one. The mock knows nothing (hasCustomer false). */
  orderCustomerHistory(orderId: string): Promise<OrderCustomerHistory & { mock: boolean }>;
}

/** What the mock was asked to do — handy in tests and for the "mock" notes in the admin. */
export const mockShopifyLog: Array<{ op: string; detail: string }> = [];

export const mockShopify: KeyShopifyAdapter = {
  live: false,
  async createDiscountCode(d) {
    mockShopifyLog.push({ op: "createDiscountCode", detail: d.code });
    return { ok: true, ref: `mock-discount-${d.code}`, message: "Mock: code not created in Shopify.", mock: true };
  },
  async deactivateDiscountCode(id) {
    mockShopifyLog.push({ op: "deactivateDiscountCode", detail: id });
    return { ok: true, ref: id, message: "Mock: code not deactivated in Shopify.", mock: true };
  },
  async reactivateDiscountCode(id) {
    mockShopifyLog.push({ op: "reactivateDiscountCode", detail: id });
    return { ok: true, ref: id, message: "Mock: code not reactivated in Shopify.", mock: true };
  },
  async createGiftBoxDraftOrder(g) {
    mockShopifyLog.push({ op: "createGiftBoxDraftOrder", detail: g.item ? `${g.memberNo}:${g.item.title}` : String(g.memberNo) });
    return { ok: true, ref: null, name: null, message: "Mock: no draft order created — send the box by hand.", mock: true };
  },
  async updateGiftBoxDraftOrder(id, g, change) {
    mockShopifyLog.push({ op: "updateGiftBoxDraftOrder", detail: `${id}:${change}:${g.item ? g.item.title : g.memberNo}` });
    // Not ok: a draft that exists in Shopify was NOT changed, so the Ship list must say so.
    return { ok: false, ref: null, name: null, message: "Mock: Shopify isn't connected, so the draft order was not updated.", mock: true };
  },
  async completeGiftBoxDraftOrder(id) {
    mockShopifyLog.push({ op: "completeGiftBoxDraftOrder", detail: id });
    return { ok: false, ref: null, name: null, message: "Mock: Shopify isn't connected, so the draft order was not placed as an order.", mock: true };
  },
  async createMiniDraftOrder(m) {
    mockShopifyLog.push({ op: "createMiniDraftOrder", detail: `${m.receiptId}:${m.mini}` });
    // No fake checkout link: nothing may email a shopper a link that does not exist.
    return { ok: false, ref: null, name: null, invoiceUrl: null, message: "Mock: Shopify is on hold, so no claim link was made.", mock: true };
  },
  async issueStoreCredit(input) {
    mockShopifyLog.push({ op: "issueStoreCredit", detail: `${input.email}:${input.cents}` });
    return { ok: false, ref: null, message: "Mock: store credit not issued.", mock: true };
  },
  async createTrialDiscount(d) {
    mockShopifyLog.push({ op: "createTrialDiscount", detail: `${d.code}:${d.email}:${d.percentOff}` });
    return { ok: true, ref: `mock-discount-${d.code}`, tiedToEmail: false, message: "Mock: code not created in Shopify.", mock: true };
  },
  async retargetTrialDiscount(input) {
    mockShopifyLog.push({ op: "retargetTrialDiscount", detail: `${input.code}:${input.oldEmail}>${input.newEmail}` });
    return { ok: true, ref: input.discountId, tiedToEmail: false, message: "Mock: code not changed in Shopify.", mock: true };
  },
  async orderCustomerHistory(orderId) {
    mockShopifyLog.push({ op: "orderCustomerHistory", detail: orderId });
    // Nothing is known in mock mode: the sale reads as "new customer: not known" and earns no invite bonus on its own.
    return { ok: false, hasCustomer: false, numberOfOrders: null, firstOrderId: null, message: "Mock: Shopify was not asked.", mock: true };
  },
};

/** The Admin API version the adapter talks to (SHOPIFY_API_VERSION, default below). */
export function shopifyApiVersion(): string {
  return process.env.SHOPIFY_API_VERSION?.trim() || "2025-10";
}

/** The Admin GraphQL endpoint for a store domain (your-store.myshopify.com; a bare handle or https:// is forgiven). */
export function adminGraphqlUrl(domain: string, version: string = shopifyApiVersion()): string {
  return `https://${normalizeShopDomain(domain) ?? domain.trim()}/admin/api/${version}/graphql.json`;
}

async function gql(req: GqlRequest): Promise<unknown> {
  const domain = shopifyStoreDomain();
  if (!domain) return { errors: "SHOPIFY_STORE_DOMAIN is not set." };
  // Token from shopify-auth (admin token or Dev Dashboard app). A 401 on the app's token refreshes it once.
  const last = await withShopifyToken(async (token) => {
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await timedFetch(adminGraphqlUrl(domain), {
        method: "POST",
        headers: { "content-type": "application/json", "x-shopify-access-token": token },
        body: JSON.stringify(req),
      });
      if (res.status !== 429 && res.status < 500) break;
      await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
    }
    return res!;
  });
  if (!last.ok) return { errors: `Shopify HTTP ${last.status}` };
  return last.json();
}

async function safely<T extends AdapterResult>(fn: () => Promise<T>, fallback: (message: string) => T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    return fallback(e instanceof Error ? e.message : "Shopify call failed.");
  }
}

export const realShopify: KeyShopifyAdapter = {
  live: true,
  createDiscountCode: (d) =>
    safely(
      async () => {
        const r = parseDiscountMutation(await gql(discountCreateRequest(d)), "discountCodeBasicCreate");
        if (r.alreadyExists) return { ok: true, ref: null, message: "Code already exists in Shopify.", mock: false };
        return { ok: r.ok, ref: r.id, message: r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, message, mock: false }),
    ),
  deactivateDiscountCode: (id) =>
    safely(
      async () => {
        const r = parseDiscountMutation(await gql(discountDeactivateRequest(id)), "discountCodeDeactivate");
        return { ok: r.ok, ref: r.id, message: r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, message, mock: false }),
    ),
  reactivateDiscountCode: (id, endsAt) =>
    safely(
      async () => {
        const on = parseDiscountMutation(await gql(discountActivateRequest(id)), "discountCodeActivate");
        if (!on.ok) return { ok: false, ref: null, message: on.message, mock: false };
        if (!endsAt) return { ok: true, ref: on.id, message: on.message, mock: false };
        const end = parseDiscountMutation(await gql(discountEndsAtRequest(id, endsAt)), "discountCodeBasicUpdate");
        if (end.ok) return { ok: true, ref: end.id ?? on.id, message: "ok", mock: false };
        // Never leave a code on with no end date: switch it back off and report the failure.
        await gql(discountDeactivateRequest(id)).catch(() => null);
        return { ok: false, ref: null, message: `The code's end date could not be put back, so it was left off: ${end.message}`, mock: false };
      },
      (message) => ({ ok: false, ref: null, message, mock: false }),
    ),
  createGiftBoxDraftOrder: (g) =>
    safely(
      async () => {
        const r = parseDraftOrder(await gql(giftBoxDraftOrderRequest(g.item ? g : { ...g, variantId: g.variantId ?? process.env.KEY_GIFT_BOX_VARIANT_ID ?? null })));
        return { ok: r.ok, ref: r.id, name: r.name, message: r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, name: null, message, mock: false }),
    ),
  updateGiftBoxDraftOrder: (id, g, change) =>
    safely(
      async () => {
        const r = parseDraftOrderUpdate(await gql(giftBoxDraftOrderUpdateRequest(id, g.item ? g : { ...g, variantId: g.variantId ?? process.env.KEY_GIFT_BOX_VARIANT_ID ?? null }, change)));
        return { ok: r.ok, ref: r.id, name: r.name, message: r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, name: null, message, mock: false }),
    ),
  completeGiftBoxDraftOrder: (id) =>
    safely(
      async () => {
        const r = parseDraftOrderComplete(await gql(draftOrderCompleteRequest(id)));
        return { ok: r.ok, ref: r.id, name: r.name, message: r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, name: null, message, mock: false }),
    ),
  createMiniDraftOrder: (m) =>
    safely(
      async () => {
        const r = parseMiniDraftOrder(await gql(miniDraftOrderRequest(m)));
        return { ok: r.ok, ref: r.id, name: r.name, invoiceUrl: r.invoiceUrl, message: r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, name: null, invoiceUrl: null, message, mock: false }),
    ),
  issueStoreCredit: (input) =>
    safely(
      async () => {
        let customerId = parseCustomerLookup(await gql(customerLookupRequest(input.email)));
        if (!customerId) {
          const created = parseCustomerCreate(await gql(customerCreateRequest(input.email, input.name)));
          if (!created.ok || !created.id) return { ok: false, ref: null, message: `Could not create the customer: ${created.message}`, mock: false };
          customerId = created.id;
        }
        const r = parseStoreCredit(await gql(storeCreditRequest(customerId, input.cents)));
        return { ok: r.ok, ref: r.id, message: r.ok ? "Store credit issued." : r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, message, mock: false }),
    ),
  createTrialDiscount: (d) =>
    safely(
      async () => {
        // Tie it to their email: find (or make) the Shopify customer. If that fails, the code is still one use in total.
        let customerId: string | null = null;
        try {
          customerId = parseCustomerLookup(await gql(customerLookupRequest(d.email)));
          if (!customerId) {
            const created = parseCustomerCreate(await gql(customerCreateRequest(d.email, d.name)));
            customerId = created.ok ? created.id : null;
          }
        } catch {
          customerId = null;
        }
        const r = parseDiscountMutation(await gql(trialDiscountCreateRequest(d, customerId)), "discountCodeBasicCreate");
        return { ok: r.ok, ref: r.id, tiedToEmail: Boolean(customerId), message: r.ok && !customerId ? "Made, but not tied to their email (the Shopify customer could not be set): one use in total." : r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, tiedToEmail: false, message, mock: false }),
    ),
  retargetTrialDiscount: (input) =>
    safely(
      async () => {
        let customerId = parseCustomerLookup(await gql(customerLookupRequest(input.newEmail)));
        if (!customerId) {
          const created = parseCustomerCreate(await gql(customerCreateRequest(input.newEmail, input.name)));
          customerId = created.ok ? created.id : null;
        }
        if (!customerId) return { ok: false, ref: null, tiedToEmail: false, message: "The Shopify customer for the new email could not be found or made.", mock: false };
        const oldId = await gql(customerLookupRequest(input.oldEmail)).then(parseCustomerLookup).catch(() => null);
        const r = parseDiscountMutation(await gql(trialDiscountRetargetRequest(input.discountId, input.code, input.newEmail, customerId, oldId)), "discountCodeBasicUpdate");
        return { ok: r.ok, ref: r.id ?? input.discountId, tiedToEmail: r.ok, message: r.message, mock: false };
      },
      (message) => ({ ok: false, ref: null, tiedToEmail: false, message, mock: false }),
    ),
  orderCustomerHistory: async (orderId) => {
    try {
      return { ...parseOrderCustomerHistory(await gql(orderCustomerHistoryRequest(orderId))), mock: false };
    } catch (e) {
      return { ok: false, hasCustomer: false, numberOfOrders: null, firstOrderId: null, message: e instanceof Error ? e.message : "Shopify call failed.", mock: false };
    }
  },
};

export function keyShopify(): KeyShopifyAdapter {
  if (keyMockMode() || !shopifyConfigured()) return mockShopify;
  return realShopify;
}
