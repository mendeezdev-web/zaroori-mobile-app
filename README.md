# Zaroori Scout (phone app)

The scout's capture app for Android and iPhone, built with Expo (React Native). It does the same job as
`/scout-app` on the dashboard: photo, item, vendor, price, saved on the phone first and uploaded when there is signal.

## Run it on your own phone

1. Copy `.env.example` to `.env` and fill in the three values (the same public values the dashboard uses).
2. `npm install`
3. `npx expo start`
4. Install **Expo Go** on the phone and scan the QR code the command prints. The phone and the computer must be on the same Wi-Fi.

## How it fits together

- `src/components/ui/`: the building blocks (button, input, card, badge and so on), written the shadcn way: Tailwind class names through NativeWind, with variants. Colours and sizes live in `tailwind.config.js`.
- `App.tsx`: sign-in gate, header, and the two tabs (Capture, My entries).
- `src/screens/Capture.tsx`: one question per screen (photo, name, shop, price, check), then a saved screen. After the photo, the item name is filled in by the dashboard
  (`POST /api/mobile/scout-photo`, signed with the scout's own token).
- `src/lib/queue.ts`: the offline queue. An entry leaves the phone only after the server confirms the row.
  Rules match `dashboard/lib/scout/offline/sync.ts`.
- `src/lib/catalog.ts`: vendors and products, kept on the phone so the pickers work with no signal.

Data goes straight to Supabase as the signed-in scout, so the database's row-level security applies as on the website.

## Check before shipping

```bash
npx tsc --noEmit
npx expo lint
npx expo-doctor
```

## Build installable apps

Store builds use EAS: `npx eas-cli@latest build --platform android` (or `ios`). This needs an Expo account,
a Google Play developer account for Android, and an Apple developer account for iPhone. Set the three
`EXPO_PUBLIC_` values as EAS environment variables, since `.env` is not uploaded.
The app id in `app.json` is `com.zaroori.scout`; change it there before the first store build if you want a different one.
