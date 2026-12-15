import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { Camera, Check, Plus, Search, Sparkles } from "lucide-react-native";

import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { PickerField } from "../components/ui/picker-field";
import { Text } from "../components/ui/text";
import { type Catalog, type Vendor, rememberShop } from "../lib/catalog";
import { DASHBOARD_URL } from "../lib/config";
import { closestProduct } from "../lib/match";
import { nameFromPhoto } from "../lib/naming";
import { type Photo, choosePhoto, takePhoto } from "../lib/photo";
import { enqueue, retryNow, useQueue } from "../lib/queue";
import { addShop } from "../lib/shops";
import { MAX_CARTON, PRICE_UNITS, type PriceUnit, type QuotedAs, UNIT_LABEL, describeQuotedAs, money, perPiece, unitSize, unitWords } from "../lib/units";
import { type LiveVerdict, type Verdict, verdictFor } from "../lib/verdict";
import { cn } from "../lib/utils";
import { color } from "../theme";

/** One question per screen, in this order. "done" is the thank-you screen after saving. */
const ORDER = ["photo", "name", "shop", "price", "check"] as const;
type Step = (typeof ORDER)[number] | "done";

const QUESTION: Record<(typeof ORDER)[number], { title: string; help: string }> = {
  photo: { title: "Take a photo of the item", help: "One clear photo. Fill the picture with the item." },
  name: { title: "What is this item?", help: "Use the name the seller uses." },
  shop: { title: "Which shop is it from?", help: "Tap the shop you are standing at." },
  price: { title: "What price did the seller say?", help: "In rupees. Pick what the price is for: one piece, a dozen or a carton." },
  check: { title: "Check, then save", help: "Tap a line to fix it." },
};

/** Longest list of shops drawn at once. Past this the scout searches, which is faster than scrolling anyway. */
const SHOPS_SHOWN = 40;

/** How many were bought, typed as digits in the price's unit. Empty means nothing was bought. */
function readStock(text: string, unit: PriceUnit, size: number | null): { count: number | null; pieces: number | null; problem?: string } {
  if (text.trim() === "") return { count: null, pieces: null };
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1) return { count: null, pieces: null, problem: `Type how many ${unitWords(unit, 2)}, like ${unit === "piece" ? 24 : 5}. Leave it empty if you bought none.` };
  if (size == null) return { count, pieces: null };
  if (count * size > 100_000) return { count, pieces: null, problem: "That is too many pieces. Check the number." };
  return { count, pieces: count * size };
}

/** Reads the price box. Empty means the seller gave no price. */
function readPrice(text: string): { amount: number | null; problem?: string } {
  if (text.trim() === "") return { amount: null };
  const amount = Number(text.replace(/,/g, ""));
  if (!(amount > 0 && amount <= 1_000_000)) return { amount: null, problem: "Enter the price in numbers, like 450." };
  return { amount };
}

/**
 * Capture, one question at a time: photo, name, shop, price, then a check screen before saving.
 * The entry is saved on the phone first and uploaded when there is signal.
 */
/** The verdict for the answers on the check screen. `key` says which answers it was asked for. */
type VerdictState = { key: string; status: "loading" } | { key: string; status: "ok"; live: LiveVerdict } | { key: string; status: "error"; error: string };

export function Capture({ userId, catalog, active, onSeeEntries, onShopAdded }: { userId: string; catalog: Catalog; active: boolean; onSeeEntries: () => void; onShopAdded: (vendor: Vendor) => void }) {
  const queue = useQueue();
  const [step, setStep] = useState<Step>("photo");
  // True while fixing one answer from the check screen: Next then goes straight back there.
  const [fixing, setFixing] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [itemName, setItemName] = useState("");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [skuId, setSkuId] = useState<string | null>(null);
  // True once the scout has chosen in the product list themselves. Until then the match is worked out for them.
  const [skuPicked, setSkuPicked] = useState(false);
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [stock, setStock] = useState("");
  // What the price is for. Kept from item to item, since one stall usually sells the same way.
  const [unit, setUnit] = useState<PriceUnit>("piece");
  const [cartonSize, setCartonSize] = useState("");
  const [shopSearch, setShopSearch] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedName, setSavedName] = useState("");
  const [saving, setSaving] = useState(false);
  // Which way a photo is being fetched right now, so the button that was pressed is the one that spins.
  const [source, setSource] = useState<"camera" | "gallery" | null>(null);
  const opening = source !== null;
  // How the name got there: being read from the photo, filled in from it, or left to the scout (with why).
  const [reading, setReading] = useState(false);
  const [filled, setFilled] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const readRun = useRef(0);
  const [verdict, setVerdict] = useState<VerdictState | null>(null);
  const verdictRun = useRef(0);
  // The form for a shop that is not in the list yet.
  const [newShop, setNewShop] = useState<{ name: string; market: string } | null>(null);
  const [addingShop, setAddingShop] = useState(false);
  const [shopNote, setShopNote] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  // A shop the office has since removed no longer counts as picked.
  const shop = catalog.vendors.find((vendor) => vendor.id === vendorId) ?? null;
  // The photo reader's match comes first. Without one, the item's name is compared with our product names.
  const product = catalog.skus.find((sku) => sku.id === skuId) ?? (skuPicked ? null : closestProduct(itemName, catalog.skus));
  const productFound = product !== null && !skuPicked;
  const index = step === "done" ? ORDER.length : ORDER.indexOf(step);

  // What the item would be saved with. The verdict is asked again whenever any of it changes.
  // The typed price is for one unit. What is saved and judged is the price of one piece.
  const size = unitSize(unit, cartonSize);
  const typed = readPrice(price).amount;
  const quoted = typed != null && size != null ? perPiece(typed, size) : null;
  const quotedAs: QuotedAs | null = unit !== "piece" && typed != null && size != null ? { unit, size, price: typed } : null;
  const bought = readStock(stock, unit, size);
  const question = { item_name: itemName.trim(), sku_id: product?.id ?? null, vendor_id: shop?.id ?? null, quoted_price: quoted, notes: notes.trim() || null, quoted_as: quotedAs };
  const questionKey = JSON.stringify(question);
  const questionRef = useRef(question);
  useEffect(() => {
    questionRef.current = question;
  });
  const currentVerdict = verdict?.key === questionKey ? verdict : null;

  /** Asks whether to buy, for the answers as they are now. An answer for answers since changed is thrown away. */
  const askVerdict = async () => {
    const asked = questionRef.current;
    const key = JSON.stringify(asked);
    const run = ++verdictRun.current;
    setVerdict({ key, status: "loading" });
    const result = await verdictFor(asked);
    if (run !== verdictRun.current) return;
    setVerdict(result.ok ? { key, status: "ok", live: result.live } : { key, status: "error", error: result.error });
  };
  const askRef = useRef(askVerdict);
  useEffect(() => {
    askRef.current = askVerdict;
  });

  // On the check screen with signal, the verdict is asked by itself. A failed ask waits for Try again.
  const wantVerdict = step === "check" && queue.online && DASHBOARD_URL !== "" && question.item_name !== "" && verdict?.key !== questionKey;
  useEffect(() => {
    if (!wantVerdict) return;
    const timer = setTimeout(() => void askRef.current(), 0);
    return () => clearTimeout(timer);
  }, [wantVerdict, questionKey]);

  const goTo = (next: Step) => {
    setErrors({});
    setStep(next);
    if (next === "check" || next === "done" || next === "photo") setFixing(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const back = () => {
    if (step === "done" || step === "photo") return;
    goTo(fixing ? "check" : ORDER[index - 1]);
  };

  // The phone's own back button goes one question back instead of closing the app.
  const backRef = useRef(back);
  useEffect(() => {
    backRef.current = back;
  });
  const canGoBack = active && step !== "photo" && step !== "done" && !saving;
  useEffect(() => {
    if (!canGoBack) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      backRef.current();
      return true;
    });
    return () => subscription.remove();
  }, [canGoBack]);

  /** Names the item from the photo. A retake starts a new read, and the answer to the old photo is thrown away. */
  const readName = async (base64: string) => {
    const run = ++readRun.current;
    setFilled(false);
    setReadNote(null);
    if (!queue.online) return setReadNote("No signal, so type the name yourself.");
    setReading(true);
    const result = await nameFromPhoto(base64);
    if (run !== readRun.current) return;
    setReading(false);
    if (!result.ok) return setReadNote(result.error);
    // Never overwrite what the scout typed or picked while waiting.
    setItemName((current) => (current.trim() ? current : result.name));
    if (result.skuId && catalog.skus.some((sku) => sku.id === result.skuId)) setSkuId((current) => current ?? result.skuId);
    setFilled(true);
  };

  const pick = async (from: "camera" | "gallery") => {
    setErrors({});
    setSource(from);
    try {
      const result = await (from === "camera" ? takePhoto() : choosePhoto());
      if ("denied" in result) return setErrors({ photo: "denied" });
      if ("cancelled" in result) return;
      const wasFixing = fixing;
      setPhoto(result.photo);
      setItemName("");
      setSkuId(null);
      setSkuPicked(false);
      void readName(result.photo.base64);
      // A new photo means a new name, so the name is asked again even when fixing from the check screen.
      goTo("name");
      setFixing(wasFixing);
    } catch {
      setErrors({ photo: "The photo could not be opened. Try again." });
    } finally {
      setSource(null);
    }
  };

  /** What is wrong with one answer, or null. Only the question on screen is checked, so nothing is asked early. */
  const problemWith = (which: Step): Record<string, string> | null => {
    if (which === "photo") return photo ? null : { photo: "Take a photo first." };
    if (which === "name") {
      if (!itemName.trim()) return { item_name: reading ? "Still reading the photo. Wait a moment, or type the name." : "Type the name of the item." };
      return itemName.trim().length > 200 ? { item_name: "That name is too long. Make it shorter." } : null;
    }
    if (which === "shop") return shop ? null : { vendor_id: "Tap a shop in the list." };
    if (which === "price") {
      const found: Record<string, string> = {};
      const problem = readPrice(price).problem;
      if (problem) found.price = problem;
      if (notes.trim().length > 2000) found.notes = "That note is too long. Make it shorter.";
      const stockProblem = bought.problem;
      if (stockProblem) found.stock = stockProblem;
      if (unit === "carton" && size == null && (price.trim() !== "" || stock.trim() !== "")) found.carton = `Type how many pieces are in one carton, like 48. Up to ${MAX_CARTON.toLocaleString("en-US")}.`;
      else if (typed != null && quoted != null && quoted < 0.01) found.price = "That is less than one paisa a piece. Check the price.";
      return Object.keys(found).length > 0 ? found : null;
    }
    return null;
  };

  const next = () => {
    if (step === "done" || step === "check") return;
    const problem = problemWith(step);
    if (problem) return setErrors(problem);
    goTo(fixing ? "check" : ORDER[index + 1]);
  };

  const fix = (which: Step) => {
    goTo(which);
    setFixing(true);
  };

  const save = async () => {
    // Everything was checked on the way here, but check again: an answer may have been cleared since.
    for (const which of ORDER) {
      const problem = problemWith(which);
      if (problem) {
        fix(which);
        return setErrors(problem);
      }
    }
    if (!photo || !shop) return;

    setSaving(true);
    try {
      const name = itemName.trim();
      const seen = currentVerdict?.status === "ok" ? { verdict: currentVerdict.live.verdict, reason: currentVerdict.live.reason, seal: currentVerdict.live.seal } : null;
      await enqueue({ item_name: name, sku_id: product?.id ?? null, vendor_id: shop.id, quoted_price: quoted, notes: notes.trim() || null, stock_qty: bought.pieces, seen, quoted_as: quotedAs }, photo.uri, userId);
      readRun.current += 1;
      verdictRun.current += 1;
      setVerdict(null);
      setShopNote(null);
      setReading(false);
      setFilled(false);
      setReadNote(null);
      setPhoto(null);
      setItemName("");
      setSkuId(null);
      setSkuPicked(false);
      setPrice("");
      setNotes("");
      setStock("");
      setShopSearch("");
      // The shop stays picked: scouts usually capture several items at one stall.
      setSavedName(name);
      goTo("done");
    } catch (error) {
      setErrors({ form: error instanceof Error ? error.message : "Could not save. Try again." });
    } finally {
      setSaving(false);
    }
  };

  const openNewShop = () => {
    setErrors({});
    // A search with no match is most likely the new shop's name. Scouts tend to stay in one market.
    setNewShop({ name: shopSearch.trim(), market: shop?.market ?? "" });
  };

  const saveNewShop = async () => {
    if (!newShop || addingShop) return;
    const name = newShop.name.trim().replace(/\s+/g, " ");
    const market = newShop.market.trim().replace(/\s+/g, " ");
    if (!name) return setErrors({ shop_name: "Type the name of the shop." });
    if (name.length > 120) return setErrors({ shop_name: "That name is too long. Make it shorter." });
    if (market.length > 120) return setErrors({ shop_market: "That market name is too long. Make it shorter." });
    setAddingShop(true);
    try {
      const result = await addShop(name, market || null, userId, queue.online);
      if (!result.ok) return setErrors({ shop_name: result.error });
      onShopAdded(result.vendor);
      if (!result.kept) void rememberShop(result.vendor);
      setVendorId(result.vendor.id);
      setShopSearch("");
      setNewShop(null);
      setShopNote(result.kept ? `${result.vendor.name} is saved on this phone. It is sent to the office with your items when there is signal.` : null);
      goTo(fixing ? "check" : "price");
    } catch {
      setErrors({ shop_name: "The shop could not be saved. Try again." });
    } finally {
      setAddingShop(false);
    }
  };

  const another = () => {
    goTo("photo");
    void pick("camera");
  };

  const shops = useMemo(() => {
    const q = shopSearch.trim().toLowerCase();
    const matching = q ? catalog.vendors.filter((vendor) => `${vendor.name} ${vendor.market ?? ""}`.toLowerCase().includes(q)) : catalog.vendors;
    // The shop already picked goes first, so "same shop again" is one tap on Next.
    return [...matching].sort((a, b) => Number(b.id === vendorId) - Number(a.id === vendorId));
  }, [catalog.vendors, shopSearch, vendorId]);

  const uploadLine = queue.pending === 0 ? "Everything is uploaded" : `${queue.pending} ${queue.pending === 1 ? "item is" : "items are"} waiting to upload`;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
      <ScrollView ref={scroll} contentContainerClassName="grow gap-4 p-4 pb-6" keyboardShouldPersistTaps="handled">
        {step !== "done" && (
          <>
            <View className="gap-2" accessibilityRole="progressbar" accessibilityLabel={`Step ${index + 1} of ${ORDER.length}`}>
              <Text className="text-[13px] font-bold text-muted-foreground">
                Step {index + 1} of {ORDER.length}
              </Text>
              <View className="flex-row gap-1.5">
                {ORDER.map((name, at) => (
                  <View key={name} className={cn("h-1.5 flex-1 rounded-full", at <= index ? "bg-primary-deep" : "bg-border")} />
                ))}
              </View>
            </View>
            <View className="gap-1">
              <Text accessibilityRole="header" className={TITLE}>{QUESTION[step].title}</Text>
              <Text className={HELP}>{QUESTION[step].help}</Text>
            </View>
          </>
        )}

        {step === "photo" && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={photo ? "Take the photo again" : "Open the camera"}
              disabled={opening}
              onPress={() => void pick("camera")}
              className={cn("aspect-[4/3] items-center justify-center gap-3 overflow-hidden rounded-card", photo ? "bg-foreground" : "border-2 border-dashed border-border bg-muted", errors.photo && "border-destructive")}
            >
              {photo ? (
                <>
                  <Image source={{ uri: photo.uri }} className="absolute inset-0 h-full w-full" resizeMode="contain" />
                  <View className={RETAKE}><Text className="text-sm font-semibold text-background">Take it again</Text></View>
                </>
              ) : opening ? (
                <ActivityIndicator color={color.ink} />
              ) : (
                <>
                  <View className="h-[76px] w-[76px] items-center justify-center rounded-full bg-primary"><Camera size={34} color={color.ink} /></View>
                  <Text className="font-bold">Tap here to open the camera</Text>
                </>
              )}
            </Pressable>
            {errors.photo === "denied" ? (
              <Alert variant="warning">
                <Text>The camera is switched off for this app. Allow it in the phone settings, then come back.</Text>
                <Button variant="outline" onPress={() => void Linking.openSettings()}>
                  <Text>Open phone settings</Text>
                </Button>
              </Alert>
            ) : errors.photo ? (
              <Text accessibilityRole="alert" className={ERROR}>{errors.photo}</Text>
            ) : null}
            <Button variant="ghost" disabled={opening} loading={source === "gallery"} onPress={() => void pick("gallery")}>
              <Text>Use a photo already on this phone</Text>
            </Button>

            <View className="mt-auto flex-row items-center gap-2.5 rounded-card bg-muted p-3 pl-3.5">
              <View className={cn("h-2.5 w-2.5 rounded-full", queue.online ? "bg-success" : "bg-warning")} />
              <View className="flex-1">
                <Text className="text-sm font-semibold">{queue.online ? uploadLine : `No signal · ${uploadLine.toLowerCase()}`}</Text>
                {queue.failing > 0 && queue.lastError ? (
                  <Text numberOfLines={2} className="mt-0.5 text-[13px] text-muted-foreground">Trying again by itself. Last problem: {queue.lastError}</Text>
                ) : !queue.online ? (
                  <Text className="mt-0.5 text-[13px] text-muted-foreground">Keep going. Items are kept on this phone and upload later.</Text>
                ) : null}
              </View>
              {queue.pending > 0 && queue.online && (
                <Button variant="outline" size="sm" loading={queue.syncing} onPress={() => void retryNow()}>
                  <Text>{queue.syncing ? "Uploading" : "Upload now"}</Text>
                </Button>
              )}
            </View>
          </>
        )}

        {step === "name" && (
          <>
            {photo && <Image source={{ uri: photo.uri }} className="aspect-video w-full rounded-card bg-muted" resizeMode="contain" accessibilityIgnoresInvertColors />}
            <Input
              accessibilityLabel="Item name"
              value={itemName}
              onChangeText={(text) => {
                setItemName(text);
                setFilled(false);
                if (errors.item_name) setErrors({});
              }}
              placeholder={reading ? "Reading the photo…" : "For example: steel water bottle"}
              invalid={Boolean(errors.item_name)}
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={next}
              className="min-h-[60px] text-xl font-semibold"
            />
            {errors.item_name ? (
              <Text accessibilityRole="alert" className={ERROR}>{errors.item_name}</Text>
            ) : reading ? (
              <View className="flex-row items-center gap-2.5">
                <ActivityIndicator color={color.ink} />
                <Text className="flex-1 text-[15px] text-muted-foreground">Reading the name from your photo. You can also type it.</Text>
              </View>
            ) : filled ? (
              <Alert variant="tip" className="flex-row items-start gap-2">
                <Sparkles size={18} color={color.ink} />
                <Text className="flex-1">We read this from your photo. If it is wrong, tap the name and fix it.</Text>
              </Alert>
            ) : readNote ? (
              <Text className={HELP}>{readNote}</Text>
            ) : null}
          </>
        )}

        {step === "shop" && (
          <>
            {catalog.vendors.length > 8 && (
              <View className="justify-center">
                <Input accessibilityLabel="Search shops" value={shopSearch} onChangeText={setShopSearch} placeholder="Search by shop or market" autoCorrect={false} returnKeyType="search" className="pl-11" />
                <View className="absolute left-3.5" pointerEvents="none"><Search size={18} color={color.muted} /></View>
              </View>
            )}
            {errors.vendor_id && <Text accessibilityRole="alert" className={ERROR}>{errors.vendor_id}</Text>}
            <View className="gap-2" accessibilityRole="radiogroup">
              {shops.slice(0, SHOPS_SHOWN).map((vendor) => {
                const chosen = vendor.id === vendorId;
                return (
                  <Pressable
                    key={vendor.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: chosen }}
                    onPress={() => {
                      setVendorId(vendor.id);
                      // Picking a shop is the whole answer, so move on without a second tap.
                      goTo(fixing ? "check" : "price");
                    }}
                    className={cn("min-h-[60px] flex-row items-center gap-3 rounded-field border px-3.5 py-2.5 active:bg-muted", chosen ? "border-primary-deep bg-accent" : "border-border")}
                  >
                    <View className={cn("h-6 w-6 items-center justify-center rounded-full border-2", chosen ? "border-foreground" : "border-border")}>{chosen && <View className="h-3 w-3 rounded-full bg-foreground" />}</View>
                    <View className="flex-1">
                      <Text className="text-[17px] font-semibold">{vendor.name}</Text>
                      {chosen && !shopSearch ? <Text className="mt-0.5 text-sm text-muted-foreground">Your last shop{vendor.market ? ` · ${vendor.market}` : ""}</Text> : vendor.market ? <Text className="mt-0.5 text-sm text-muted-foreground">{vendor.market}</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {catalog.vendors.length === 0 ? (
              <Alert variant="warning">
                <Text>The list of shops has not loaded yet. Open the app once where there is signal, or add the shop you are at below.</Text>
              </Alert>
            ) : shops.length === 0 ? (
              <Text className={HELP}>No shop matches “{shopSearch.trim()}”. Try a shorter word, or add it as a new shop.</Text>
            ) : shops.length > SHOPS_SHOWN ? (
              <Text className={HELP}>Showing the first {SHOPS_SHOWN} shops. Search to find the others.</Text>
            ) : null}
            {newShop ? (
              <Card className="gap-3 p-3.5">
                <Text className="text-lg font-bold">Add a new shop</Text>
                <View className="gap-2">
                  <Label className="text-[15px]">Shop name</Label>
                  <Input
                    accessibilityLabel="Shop name"
                    value={newShop.name}
                    onChangeText={(text) => {
                      setNewShop((now) => (now ? { ...now, name: text } : now));
                      if (errors.shop_name) setErrors({});
                    }}
                    placeholder="The name on the board"
                    invalid={Boolean(errors.shop_name)}
                    autoFocus
                    autoCorrect={false}
                    returnKeyType="next"
                  />
                  {errors.shop_name && <Text accessibilityRole="alert" className={ERROR}>{errors.shop_name}</Text>}
                </View>
                <View className="gap-2">
                  <Label className="text-[15px]">Market. You can skip this.</Label>
                  <Input
                    accessibilityLabel="Market"
                    value={newShop.market}
                    onChangeText={(text) => {
                      setNewShop((now) => (now ? { ...now, market: text } : now));
                      if (errors.shop_market) setErrors({});
                    }}
                    placeholder="For example: Shah Alam Market"
                    invalid={Boolean(errors.shop_market)}
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={() => void saveNewShop()}
                  />
                  {errors.shop_market && <Text accessibilityRole="alert" className={ERROR}>{errors.shop_market}</Text>}
                </View>
                {!queue.online && <Text className="text-sm text-muted-foreground">No signal. The shop is kept on this phone and sent to the office later.</Text>}
                <View className="flex-row gap-2">
                  <Button variant="outline" disabled={addingShop} onPress={() => { setNewShop(null); setErrors({}); }}>
                    <Text>Cancel</Text>
                  </Button>
                  <Button className="flex-1" loading={addingShop} onPress={() => void saveNewShop()}>
                    <Text>{addingShop ? "Adding…" : "Add shop and use it"}</Text>
                  </Button>
                </View>
              </Card>
            ) : (
              <Button variant="outline" onPress={openNewShop}>
                <Plus size={18} color={color.ink} />
                <Text>Shop not in the list? Add it</Text>
              </Button>
            )}
          </>
        )}

        {step === "price" && (
          <>
            {shopNote && (
              <Alert variant="tip">
                <Text>{shopNote}</Text>
              </Alert>
            )}
            <View className="flex-row gap-2" accessibilityRole="radiogroup" accessibilityLabel="The price is for">
              {PRICE_UNITS.map((each) => {
                const chosen = each === unit;
                return (
                  <Pressable
                    key={each}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: chosen }}
                    onPress={() => {
                      setUnit(each);
                      setErrors({});
                    }}
                    className={cn("min-h-touch flex-1 items-center justify-center rounded-field border-2", chosen ? "border-foreground bg-primary" : "border-border")}
                  >
                    <Text className={cn("text-base", chosen ? "font-extrabold" : "font-semibold text-muted-foreground")}>{UNIT_LABEL[each]}</Text>
                  </Pressable>
                );
              })}
            </View>
            {unit === "carton" && (
              <View className="gap-2">
                <Label className="text-[15px]">Pieces in one carton</Label>
                <Input
                  accessibilityLabel="Pieces in one carton"
                  value={cartonSize}
                  onChangeText={(text) => {
                    setCartonSize(text.replace(/[^0-9]/g, "").slice(0, 5));
                    if (errors.carton) setErrors({});
                  }}
                  keyboardType="number-pad"
                  placeholder="For example: 48"
                  invalid={Boolean(errors.carton)}
                />
                {errors.carton && <Text accessibilityRole="alert" className={ERROR}>{errors.carton}</Text>}
              </View>
            )}
            <View className={cn("min-h-[76px] flex-row items-center gap-2.5 rounded-card border px-[18px]", errors.price ? "border-destructive" : "border-input")}>
              <Text className="text-2xl font-bold text-muted-foreground">Rs</Text>
              <TextInput
                accessibilityLabel="Price in rupees"
                value={price}
                onChangeText={(text) => {
                  setPrice(text.replace(/[^0-9.,]/g, ""));
                  if (errors.price) setErrors({});
                }}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={color.muted}
                returnKeyType="done"
                className="min-h-touch flex-1 p-0 text-[34px] font-extrabold text-foreground"
              />
              {unit !== "piece" && <Text className="text-lg font-bold text-muted-foreground">a {unit}</Text>}
            </View>
            {errors.price ? (
              <Text accessibilityRole="alert" className={ERROR}>{errors.price}</Text>
            ) : quotedAs && quoted != null ? (
              <Text className="text-[17px] font-semibold">That is {money(quoted)} for one piece.</Text>
            ) : null}
            <Button
              variant="outline"
              onPress={() => {
                setPrice("");
                if (notes.trim().length > 2000) return setErrors({ notes: "That note is too long. Make it shorter." });
                goTo("check");
              }}
            >
              <Text>The seller did not give a price</Text>
            </Button>
            <View className="mt-2 gap-2">
              <Label className="text-[15px]">How many {unitWords(unit, 2)} did you buy? You can skip this.</Label>
              <Input
                accessibilityLabel="How many bought"
                value={stock}
                onChangeText={(text) => {
                  setStock(text.replace(/[^0-9]/g, "").slice(0, 6));
                  if (errors.stock) setErrors({});
                }}
                keyboardType="number-pad"
                placeholder="0"
                invalid={Boolean(errors.stock)}
              />
              {errors.stock ? (
                <Text accessibilityRole="alert" className={ERROR}>{errors.stock}</Text>
              ) : (
                <Text className="text-sm text-muted-foreground">{unit !== "piece" && bought.pieces != null ? `That is ${bought.pieces.toLocaleString("en-US")} pieces. ` : ""}{"The pieces are added to the product's stock."}</Text>
              )}
            </View>
            <View className="mt-2 gap-2">
              <Label className="text-[15px]">Anything else the seller said? You can skip this.</Label>
              <Input accessibilityLabel="Note" value={notes} onChangeText={setNotes} multiline placeholder="Smallest order, colours, delivery time" invalid={Boolean(errors.notes)} className="min-h-[88px] pt-3" textAlignVertical="top" />
              {errors.notes && <Text accessibilityRole="alert" className={ERROR}>{errors.notes}</Text>}
            </View>
          </>
        )}

        {step === "check" && (
          <>
            <VerdictCard
              state={currentVerdict}
              online={queue.online}
              quoted={quoted}
              ourProduct={product !== null}
              unit={unit}
              size={size}
              onRetry={() => void askVerdict()}
              onNewPrice={() => fix("price")}
            />
            <Card className="overflow-hidden">
              {photo && (
                <Pressable accessibilityRole="button" accessibilityLabel="Change the photo" onPress={() => fix("photo")}>
                  <Image source={{ uri: photo.uri }} className="aspect-video w-full bg-muted" resizeMode="contain" />
                  <View className={RETAKE}><Text className="text-sm font-semibold text-background">Change photo</Text></View>
                </Pressable>
              )}
              <Line label="Item" value={itemName.trim()} onPress={() => fix("name")} />
              <Line label="Shop" value={shop ? `${shop.name}${shop.market ? ` · ${shop.market}` : ""}` : "Not picked"} onPress={() => fix("shop")} />
              <Line label="Price" value={quoted == null ? "No price given" : quotedAs ? `${describeQuotedAs(quotedAs)} · ${money(quoted)} each` : money(quoted)} onPress={() => fix("price")} />
              <Line
                label="Bought"
                value={bought.pieces == null ? "None bought" : unit === "piece" ? `${bought.pieces.toLocaleString("en-US")} pieces` : `${bought.count} ${unitWords(unit, bought.count ?? 0)} · ${bought.pieces.toLocaleString("en-US")} pieces`}
                faded={bought.pieces == null}
                onPress={() => fix("price")}
              />
              <Line label="Note" value={notes.trim() || "No note"} faded={!notes.trim()} onPress={() => fix("price")} last />
            </Card>
            {catalog.skus.length > 0 && (
              <View className="mt-2 gap-2">
                <Label className="text-[15px]">{productFound ? "We matched this to a product we already sell. Change it if that is wrong." : skuPicked ? "Same as a product we already sell?" : "We found no match among the products we sell. Pick one if you know it."}</Label>
                <PickerField
                  title="Our products"
                  placeholder="Not one of ours, or not sure"
                  noneLabel="Not one of ours, or not sure"
                  value={product?.id ?? null}
                  onChange={(id) => {
                    setSkuId(id);
                    setSkuPicked(true);
                  }}
                  options={catalog.skus.map((sku) => ({ id: sku.id, title: sku.name, detail: sku.code }))}
                />
              </View>
            )}
            {errors.form && <Text accessibilityRole="alert" className={ERROR}>{errors.form}</Text>}
          </>
        )}

        {step === "done" && (
          <View className="flex-1 items-center justify-center gap-2 py-6">
            <View className="h-24 w-24 items-center justify-center rounded-full bg-success"><Check size={56} strokeWidth={3} color={color.white} /></View>
            <Text accessibilityRole="header" className="mt-2 text-3xl font-extrabold">Saved</Text>
            <Text className="text-center text-lg font-semibold">{savedName}</Text>
            <Text className={cn(HELP, "text-center")}>
              {queue.pending === 0 ? "It is uploaded. The office can see it now." : queue.online ? "It is uploading to the office now. You do not need to wait." : "No signal right now. It is safe on this phone and uploads by itself later."}
            </Text>
            <View className="mt-6 gap-2.5 self-stretch">
              <Button size="lg" disabled={opening} loading={source === "camera"} onPress={another}>
                {source !== "camera" && <Camera size={20} color={color.ink} />}
                <Text>Scout another item</Text>
              </Button>
              {shop && <Text className="text-center text-sm text-muted-foreground">Still at {shop.name}. You can change the shop on the way.</Text>}
              <Button variant="outline" onPress={onSeeEntries}>
                <Text>See my entries</Text>
              </Button>
            </View>
          </View>
        )}
      </ScrollView>

      {step !== "done" && (
        <View className="flex-row gap-2 border-t border-border bg-background px-4 py-2.5">
          {step !== "photo" && (
            <Button variant="outline" size="lg" disabled={saving} onPress={back}>
              <Text>Back</Text>
            </Button>
          )}
          {step === "check" ? (
            <Button size="lg" className="flex-1" loading={saving} onPress={() => void save()}>
              <Text>{saving ? "Saving…" : "Save item"}</Text>
            </Button>
          ) : step === "photo" && !photo ? (
            <Button size="lg" className="flex-1" disabled={opening} loading={source === "camera"} onPress={() => void pick("camera")}>
              {source !== "camera" && <Camera size={20} color={color.ink} />}
              <Text>Open the camera</Text>
            </Button>
          ) : (
            <Button size="lg" className="flex-1" onPress={next}>
              <Text>{fixing ? "Done" : "Next"}</Text>
            </Button>
          )}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const VERDICT_LOOK: Record<Verdict, { title: string; box: string; text: string }> = {
  BUY: { title: "Buy it", box: "bg-success", text: "text-success-foreground" },
  NEGOTIATE: { title: "Ask for a lower price", box: "bg-primary", text: "text-foreground" },
  TEST: { title: "Buy a few to try", box: "bg-foreground", text: "text-background" },
  SKIP: { title: "Skip it", box: "bg-destructive-soft", text: "text-destructive" },
};

/**
 * Whether to buy, shown before saving so the scout can act while still at the stall.
 * Saving never waits for it: with no signal or no answer, the office judges the item after it uploads.
 */
function VerdictCard({
  state,
  online,
  quoted,
  ourProduct,
  unit,
  size,
  onRetry,
  onNewPrice,
}: {
  state: VerdictState | null;
  online: boolean;
  quoted: number | null;
  ourProduct: boolean;
  unit: PriceUnit;
  size: number | null;
  onRetry: () => void;
  onNewPrice: () => void;
}) {
  if (!DASHBOARD_URL) return null;
  if (!online && state?.status !== "ok") {
    return (
      <Alert>
        <Text>No signal, so there is no verdict yet. Save the item and the office will judge it.</Text>
      </Alert>
    );
  }
  if (!state || state.status === "loading") {
    return (
      <View accessibilityLiveRegion="polite" className="min-h-16 flex-row items-center gap-3 rounded-card bg-muted p-3.5">
        <ActivityIndicator color={color.ink} />
        <Text className="flex-1 text-[15px] font-semibold">Checking if we should buy this…</Text>
      </View>
    );
  }
  if (state.status === "error") {
    return (
      <Alert>
        <Text>{state.error}</Text>
        <Button variant="outline" size="sm" onPress={onRetry}>
          <Text>Try again</Text>
        </Button>
      </Alert>
    );
  }
  const { verdict, reason, ask } = state.live;
  const look = VERDICT_LOOK[verdict];
  // The ask is per piece. A seller who prices by the dozen or carton is asked in that unit.
  const target = ask ? (unit !== "piece" && size != null ? `${money(ask.price * size)} a ${unit} (${money(ask.price)} each)` : money(ask.price)) : "";
  const askLine = ask
    ? ourProduct
      ? `${quoted == null ? "Aim for" : "Ask for"} ${target} or less. We sell one at ${money(ask.sellAt)}.`
      : `At ${target} or less we can sell one at ${money(ask.sellAt)}.`
    : null;
  const priceButton = quoted == null ? "Add the seller's price" : verdict === "BUY" ? null : "The seller changed the price";
  return (
    <View accessibilityLiveRegion="polite" className={cn("gap-2 rounded-card p-4", look.box)}>
      <Text accessibilityRole="header" className={cn("text-2xl font-extrabold", look.text)}>{look.title}</Text>
      <Text className={cn("text-[15px] leading-[21px]", look.text)}>{reason}</Text>
      {askLine && <Text className={cn("text-[17px] font-bold", look.text)}>{askLine}</Text>}
      {priceButton && (
        <Button variant="outline" size="sm" className="mt-1 self-start bg-background" onPress={onNewPrice}>
          <Text>{priceButton}</Text>
        </Button>
      )}
    </View>
  );
}

/** One answer on the check screen. Tapping it reopens that question. */
function Line({ label, value, onPress, faded = false, last = false }: { label: string; value: ReactNode; onPress: () => void; faded?: boolean; last?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityHint={`Change the ${label.toLowerCase()}`} onPress={onPress} className={cn("min-h-16 flex-row items-center gap-3 px-3.5 py-2.5 active:bg-muted", !last && "border-b border-border")}>
      <View className="flex-1">
        <Text className="text-[13px] font-semibold text-muted-foreground">{label}</Text>
        <Text className={cn("mt-0.5 text-[17px]", faded ? "text-muted-foreground" : "font-semibold")}>{value}</Text>
      </View>
      <Text className="text-sm font-bold underline">Change</Text>
    </Pressable>
  );
}

// Looks shared by several steps.
const TITLE = "text-[26px] font-extrabold leading-8 tracking-[-0.5px]";
const HELP = "text-[15px] leading-[21px] text-muted-foreground";
const ERROR = "text-[15px] font-semibold text-destructive";
const RETAKE = "absolute bottom-3 right-3 rounded-full bg-foreground/85 px-4 py-2.5";
