import * as React from "react";
import { View, type ViewProps } from "react-native";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../../lib/utils";
import { TextClassContext } from "./text";

const alertVariants = cva("gap-3 p-3.5", {
  variants: {
    variant: {
      default: "rounded-field bg-muted",
      warning: "rounded-card bg-warning-soft",
      tip: "rounded-field bg-accent p-3",
    },
  },
  defaultVariants: { variant: "default" },
});

/** A short note set apart from the rest of the screen. */
function Alert({ className, variant, ...props }: ViewProps & VariantProps<typeof alertVariants>) {
  return (
    <TextClassContext.Provider value={cn("text-[15px] leading-[21px]", variant === "default" || variant == null ? "text-muted-foreground" : "text-foreground")}>
      <View className={cn(alertVariants({ variant }), className)} {...props} />
    </TextClassContext.Provider>
  );
}

export { Alert };
