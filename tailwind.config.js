/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./App.tsx", "./src/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      // Zaroori's colours under the names shadcn components expect.
      colors: {
        background: "#FFFFFF",
        foreground: "#17171B",
        card: "#FFFFFF",
        "card-foreground": "#17171B",
        primary: { DEFAULT: "#FFD200", deep: "#E6BD00", foreground: "#17171B" },
        secondary: { DEFAULT: "#F6F6F7", foreground: "#17171B" },
        muted: { DEFAULT: "#F6F6F7", foreground: "#6B6B76" },
        accent: { DEFAULT: "#FFF9DC", foreground: "#17171B" },
        destructive: { DEFAULT: "#DC2626", soft: "#FEE2E2", foreground: "#FFFFFF" },
        success: { DEFAULT: "#15803D", foreground: "#FFFFFF" },
        warning: { DEFAULT: "#B45309", soft: "#FEF3C7" },
        border: "#E4E4E7",
        input: "#E4E4E7",
        ring: "#17171B",
      },
      borderRadius: { field: "14px", card: "18px" },
      // Tall enough to hit with a thumb while holding a product in the other hand.
      spacing: { touch: "52px" },
    },
  },
  plugins: [],
};
