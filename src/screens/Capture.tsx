import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { Button, Input, PickerField } from "../components/ui";
import type { Catalog } from "../lib/catalog";
import { nameFromPhoto } from "../lib/naming";
import { type Photo, choosePhoto, takePhoto } from "../lib/photo";
import { enqueue, retryNow, useQueue } from "../lib/queue";
import { TOUCH, color, radius } from "../theme";

/** One question per screen, in this order. "done" is the thank-you screen after saving. */
const ORDER = ["photo", "name", "shop", "price", "check"] as const;
type Step = (typeof ORDER)[number] | "done";

const QUESTION: Record<(typeof ORDER)[number], { title: string; help: string }> = {
  photo: { title: "Take a photo of the item", help: "One clear photo. Fill the picture with the item." },
  name: { title: "What is this item?", help: "Use the name the seller uses." },
  shop: { title: "Which shop is it from?", help: "Tap the shop you are standing at." },
  price: { title: "What price did the seller say?", help: "In rupees. Numbers only." },
  check: { title: "Check, then save", help: "Tap a line to fix it." },
};

/** Longest list of shops drawn at once. Past this the scout searches, which is faster than scrolling anyway. */
const SHOPS_SHOWN = 40;

function rupees(amount: number): string {
  return `Rs ${amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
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
export function Capture({ userId, catalog, active, onSeeEntries }: { userId: string; catalog: Catalog; active: boolean; onSeeEntries: () => void }) {
  const queue = useQueue();
  const [step, setStep] = useState<Step>("photo");
  // True while fixing one answer from the check screen: Next then goes straight back there.
  const [fixing, setFixing] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [itemName, setItemName] = useState("");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [skuId, setSkuId] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");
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
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  // A shop the office has since removed no longer counts as picked.
  const shop = catalog.vendors.find((vendor) => vendor.id === vendorId) ?? null;
  const product = catalog.skus.find((sku) => sku.id === skuId) ?? null;
  const index = step === "done" ? ORDER.length : ORDER.indexOf(step);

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
      await enqueue({ item_name: name, sku_id: product?.id ?? null, vendor_id: shop.id, quoted_price: readPrice(price).amount, notes: notes.trim() || null }, photo.uri, userId);
      readRun.current += 1;
      setReading(false);
      setFilled(false);
      setReadNote(null);
      setPhoto(null);
      setItemName("");
      setSkuId(null);
      setPrice("");
      setNotes("");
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
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
      <ScrollView ref={scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {step !== "done" && (
          <>
            <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={`Step ${index + 1} of ${ORDER.length}`}>
              <Text style={styles.stepCount}>
                Step {index + 1} of {ORDER.length}
              </Text>
              <View style={styles.bars}>
                {ORDER.map((name, at) => (
                  <View key={name} style={[styles.bar, at <= index && styles.barOn]} />
                ))}
              </View>
            </View>
            <View style={styles.question}>
              <Text accessibilityRole="header" style={styles.title}>{QUESTION[step].title}</Text>
              <Text style={styles.help}>{QUESTION[step].help}</Text>
            </View>
          </>
        )}

        {step === "photo" && (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={photo ? "Take the photo again" : "Open the camera"} disabled={opening} onPress={() => void pick("camera")} style={[styles.photoBox, !photo && styles.photoEmpty, errors.photo ? styles.photoError : null]}>
              {photo ? (
                <>
                  <Image source={{ uri: photo.uri }} style={styles.photoImage} resizeMode="cover" />
                  <View style={styles.retake}><Text style={styles.retakeText}>Take it again</Text></View>
                </>
              ) : opening ? (
                <ActivityIndicator color={color.ink} />
              ) : (
                <>
                  <View style={styles.cameraDisc}><Text style={styles.cameraGlyph}>📷</Text></View>
                  <Text style={styles.photoTitle}>Tap here to open the camera</Text>
                </>
              )}
            </Pressable>
            {errors.photo === "denied" ? (
              <View style={styles.notice}>
                <Text style={styles.noticeText}>The camera is switched off for this app. Allow it in the phone settings, then come back.</Text>
                <Button label="Open phone settings" variant="outline" onPress={() => void Linking.openSettings()} />
              </View>
            ) : errors.photo ? (
              <Text accessibilityRole="alert" style={styles.error}>{errors.photo}</Text>
            ) : null}
            <Button label="Use a photo already on this phone" variant="ghost" disabled={opening} busy={source === "gallery"} onPress={() => void pick("gallery")} />

            <View style={styles.queue}>
              <View style={[styles.dot, { backgroundColor: queue.online ? color.success : color.warning }]} />
              <View style={styles.flex}>
                <Text style={styles.queueTitle}>{queue.online ? uploadLine : `No signal · ${uploadLine.toLowerCase()}`}</Text>
                {queue.failing > 0 && queue.lastError ? (
                  <Text numberOfLines={2} style={styles.queueNote}>Trying again by itself. Last problem: {queue.lastError}</Text>
                ) : !queue.online ? (
                  <Text style={styles.queueNote}>Keep going. Items are kept on this phone and upload later.</Text>
                ) : null}
              </View>
              {queue.pending > 0 && queue.online && <Button label={queue.syncing ? "Uploading" : "Upload now"} variant="outline" busy={queue.syncing} onPress={() => void retryNow()} style={styles.sync} />}
            </View>
          </>
        )}

        {step === "name" && (
          <>
            {photo && <Image source={{ uri: photo.uri }} style={styles.namePhoto} resizeMode="cover" accessibilityIgnoresInvertColors />}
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
              style={styles.bigInput}
            />
            {errors.item_name ? (
              <Text accessibilityRole="alert" style={styles.error}>{errors.item_name}</Text>
            ) : reading ? (
              <View style={styles.reading}>
                <ActivityIndicator color={color.ink} />
                <Text style={styles.readingText}>Reading the name from your photo. You can also type it.</Text>
              </View>
            ) : filled ? (
              <View style={styles.tip}>
                <Text style={styles.tipText}>✨ We read this from your photo. If it is wrong, tap the name and fix it.</Text>
              </View>
            ) : readNote ? (
              <Text style={styles.help}>{readNote}</Text>
            ) : null}
          </>
        )}

        {step === "shop" && (
          <>
            {catalog.vendors.length > 8 && <Input accessibilityLabel="Search shops" value={shopSearch} onChangeText={setShopSearch} placeholder="🔍  Search by shop or market" autoCorrect={false} returnKeyType="search" />}
            {errors.vendor_id && <Text accessibilityRole="alert" style={styles.error}>{errors.vendor_id}</Text>}
            <View style={styles.choices} accessibilityRole="radiogroup">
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
                    style={({ pressed }) => [styles.choice, chosen && styles.choiceOn, pressed && styles.choicePressed]}
                  >
                    <View style={[styles.radio, chosen && styles.radioOn]}>{chosen && <View style={styles.radioDot} />}</View>
                    <View style={styles.flex}>
                      <Text style={styles.choiceTitle}>{vendor.name}</Text>
                      {chosen && !shopSearch ? <Text style={styles.choiceDetail}>Your last shop{vendor.market ? ` · ${vendor.market}` : ""}</Text> : vendor.market ? <Text style={styles.choiceDetail}>{vendor.market}</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {catalog.vendors.length === 0 ? (
              <View style={styles.notice}>
                <Text style={styles.noticeText}>The list of shops has not loaded yet. Open the app once where there is signal, and it will be kept on this phone.</Text>
              </View>
            ) : shops.length === 0 ? (
              <Text style={styles.help}>No shop matches “{shopSearch.trim()}”. Try a shorter word.</Text>
            ) : shops.length > SHOPS_SHOWN ? (
              <Text style={styles.help}>Showing the first {SHOPS_SHOWN} shops. Search to find the others.</Text>
            ) : null}
            {catalog.vendors.length > 0 && <Text style={styles.help}>Shop not in the list? Ask the office to add it.</Text>}
          </>
        )}

        {step === "price" && (
          <>
            <View style={[styles.priceBox, errors.price ? styles.invalid : null]}>
              <Text style={styles.priceUnit}>Rs</Text>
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
                style={styles.priceInput}
              />
            </View>
            {errors.price && <Text accessibilityRole="alert" style={styles.error}>{errors.price}</Text>}
            <Button
              label="The seller did not give a price"
              variant="outline"
              onPress={() => {
                setPrice("");
                if (notes.trim().length > 2000) return setErrors({ notes: "That note is too long. Make it shorter." });
                goTo("check");
              }}
            />
            <View style={styles.extra}>
              <Text style={styles.label}>Anything else the seller said? You can skip this.</Text>
              <Input accessibilityLabel="Note" value={notes} onChangeText={setNotes} multiline placeholder="Smallest order, colours, delivery time" invalid={Boolean(errors.notes)} style={styles.notes} textAlignVertical="top" />
              {errors.notes && <Text accessibilityRole="alert" style={styles.error}>{errors.notes}</Text>}
            </View>
          </>
        )}

        {step === "check" && (
          <>
            <View style={styles.summary}>
              {photo && (
                <Pressable accessibilityRole="button" accessibilityLabel="Change the photo" onPress={() => fix("photo")}>
                  <Image source={{ uri: photo.uri }} style={styles.summaryPhoto} resizeMode="cover" />
                  <View style={styles.retake}><Text style={styles.retakeText}>Change photo</Text></View>
                </Pressable>
              )}
              <Line label="Item" value={itemName.trim()} onPress={() => fix("name")} />
              <Line label="Shop" value={shop ? `${shop.name}${shop.market ? ` · ${shop.market}` : ""}` : "Not picked"} onPress={() => fix("shop")} />
              <Line label="Price" value={readPrice(price).amount != null ? rupees(readPrice(price).amount!) : "No price given"} onPress={() => fix("price")} />
              <Line label="Note" value={notes.trim() || "No note"} faded={!notes.trim()} onPress={() => fix("price")} last />
            </View>
            {catalog.skus.length > 0 && (
              <View style={styles.extra}>
                <Text style={styles.label}>Same as a product we already sell? You can skip this.</Text>
                <PickerField
                  title="Our products"
                  placeholder="Not one of ours, or not sure"
                  noneLabel="Not one of ours, or not sure"
                  value={product?.id ?? null}
                  onChange={setSkuId}
                  options={catalog.skus.map((sku) => ({ id: sku.id, title: sku.name, detail: sku.code }))}
                />
              </View>
            )}
            {errors.form && <Text accessibilityRole="alert" style={styles.error}>{errors.form}</Text>}
          </>
        )}

        {step === "done" && (
          <View style={styles.done}>
            <View style={styles.doneDisc}><Text style={styles.doneGlyph}>✓</Text></View>
            <Text accessibilityRole="header" style={styles.doneTitle}>Saved</Text>
            <Text style={styles.doneName}>{savedName}</Text>
            <Text style={styles.doneHelp}>
              {queue.pending === 0 ? "It is uploaded. The office can see it now." : queue.online ? "It is uploading to the office now. You do not need to wait." : "No signal right now. It is safe on this phone and uploads by itself later."}
            </Text>
            <View style={styles.doneActions}>
              <Button label="📷  Scout another item" disabled={opening} busy={source === "camera"} onPress={another} style={styles.tall} />
              {shop && <Text style={styles.doneShop}>Still at {shop.name}. You can change the shop on the way.</Text>}
              <Button label="See my entries" variant="outline" onPress={onSeeEntries} />
            </View>
          </View>
        )}
      </ScrollView>

      {step !== "done" && (
        <View style={styles.footer}>
          {step !== "photo" && <Button label="Back" variant="outline" disabled={saving} onPress={back} style={styles.tall} />}
          {step === "check" ? (
            <Button label={saving ? "Saving…" : "Save item"} busy={saving} onPress={() => void save()} style={[styles.flex, styles.tall]} />
          ) : step === "photo" && !photo ? (
            <Button label="📷  Open the camera" disabled={opening} busy={source === "camera"} onPress={() => void pick("camera")} style={[styles.flex, styles.tall]} />
          ) : (
            <Button label={fixing ? "Done" : "Next"} onPress={next} style={[styles.flex, styles.tall]} />
          )}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

/** One answer on the check screen. Tapping it reopens that question. */
function Line({ label, value, onPress, faded = false, last = false }: { label: string; value: ReactNode; onPress: () => void; faded?: boolean; last?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityHint={`Change the ${label.toLowerCase()}`} onPress={onPress} style={({ pressed }) => [styles.line, !last && styles.lineRule, pressed && styles.choicePressed]}>
      <View style={styles.flex}>
        <Text style={styles.lineLabel}>{label}</Text>
        <Text style={[styles.lineValue, faded && styles.lineFaded]}>{value}</Text>
      </View>
      <Text style={styles.lineChange}>Change</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexGrow: 1, gap: 16, padding: 16, paddingBottom: 24 },
  progress: { gap: 8 },
  stepCount: { fontSize: 13, fontWeight: "700", color: color.muted },
  bars: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: color.border },
  barOn: { backgroundColor: color.yellowDeep },
  question: { gap: 4 },
  title: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.5, color: color.text },
  help: { fontSize: 15, lineHeight: 21, color: color.muted },
  label: { fontSize: 15, fontWeight: "600", color: color.text },
  error: { fontSize: 15, fontWeight: "600", color: color.danger },
  invalid: { borderColor: color.danger },
  tall: { minHeight: 56 },

  photoBox: { aspectRatio: 4 / 3, alignItems: "center", justifyContent: "center", gap: 12, overflow: "hidden", borderRadius: radius.card, backgroundColor: color.ink },
  photoEmpty: { borderWidth: 2, borderStyle: "dashed", borderColor: color.border, backgroundColor: color.surface },
  photoError: { borderColor: color.danger },
  photoImage: { ...StyleSheet.absoluteFill },
  retake: { position: "absolute", right: 12, bottom: 12, borderRadius: radius.pill, backgroundColor: "rgba(23,23,27,0.85)", paddingHorizontal: 16, paddingVertical: 10 },
  retakeText: { fontSize: 14, fontWeight: "600", color: color.white },
  cameraDisc: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", backgroundColor: color.yellow },
  cameraGlyph: { fontSize: 34 },
  photoTitle: { fontSize: 16, fontWeight: "700", color: color.text },
  notice: { gap: 12, borderRadius: radius.card, backgroundColor: color.warningSoft, padding: 14 },
  noticeText: { fontSize: 15, lineHeight: 21, color: color.text },
  queue: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: "auto", borderRadius: radius.card, backgroundColor: color.surface, padding: 12, paddingLeft: 14 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  queueTitle: { fontSize: 14, fontWeight: "600", color: color.text },
  queueNote: { marginTop: 2, fontSize: 13, color: color.muted },
  sync: { minHeight: 40, paddingHorizontal: 14 },

  namePhoto: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius.card, backgroundColor: color.surface },
  bigInput: { minHeight: 60, fontSize: 20, fontWeight: "600" },
  reading: { flexDirection: "row", alignItems: "center", gap: 10 },
  readingText: { flex: 1, fontSize: 15, color: color.muted },
  tip: { borderRadius: radius.field, backgroundColor: color.cream, padding: 12 },
  tipText: { fontSize: 15, lineHeight: 21, color: color.text },

  choices: { gap: 8 },
  choice: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: color.border, borderRadius: radius.field, paddingHorizontal: 14, paddingVertical: 10 },
  choiceOn: { borderColor: color.yellowDeep, backgroundColor: color.cream },
  choicePressed: { backgroundColor: color.surface },
  choiceTitle: { fontSize: 17, fontWeight: "600", color: color.text },
  choiceDetail: { marginTop: 2, fontSize: 14, color: color.muted },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: color.border, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: color.ink },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.ink },

  priceBox: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 76, borderWidth: 1, borderColor: color.border, borderRadius: radius.card, paddingHorizontal: 18 },
  priceUnit: { fontSize: 24, fontWeight: "700", color: color.muted },
  priceInput: { flex: 1, minHeight: TOUCH, fontSize: 34, fontWeight: "800", color: color.text, padding: 0 },
  extra: { gap: 8, marginTop: 8 },
  notes: { minHeight: 88, paddingTop: 12 },

  summary: { overflow: "hidden", borderWidth: 1, borderColor: color.border, borderRadius: radius.card },
  summaryPhoto: { width: "100%", aspectRatio: 16 / 9, backgroundColor: color.surface },
  line: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  lineRule: { borderBottomWidth: 1, borderBottomColor: color.border },
  lineLabel: { fontSize: 13, fontWeight: "600", color: color.muted },
  lineValue: { marginTop: 2, fontSize: 17, fontWeight: "600", color: color.text },
  lineFaded: { fontWeight: "400", color: color.muted },
  lineChange: { fontSize: 14, fontWeight: "700", color: color.text, textDecorationLine: "underline" },

  done: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 24 },
  doneDisc: { width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center", backgroundColor: color.success },
  doneGlyph: { fontSize: 52, fontWeight: "800", color: color.white },
  doneTitle: { marginTop: 8, fontSize: 30, fontWeight: "800", color: color.text },
  doneName: { fontSize: 18, fontWeight: "600", color: color.text, textAlign: "center" },
  doneHelp: { fontSize: 15, lineHeight: 21, color: color.muted, textAlign: "center" },
  doneActions: { alignSelf: "stretch", gap: 10, marginTop: 24 },
  doneShop: { fontSize: 14, color: color.muted, textAlign: "center" },

  footer: { flexDirection: "row", gap: 8, borderTopWidth: 1, borderTopColor: color.border, backgroundColor: color.background, paddingHorizontal: 16, paddingVertical: 10 },
});
