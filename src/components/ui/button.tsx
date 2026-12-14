import * as React from "react";
import { ActivityIndicator, Pressable, type PressableProps } from "react-native";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../../lib/utils";
import { TextClassContext } from "./text";

const buttonVariants = cva("flex-row items-center justify-center gap-2 rounded-field active:opacity-80", {
  variants: {
    variant: {
      default: "bg-primary",
      outline: "border border-border bg-background",
      secondary: "bg-secondary",
      ghost: "",
      destructive: "bg-destructive",
    },
    size: {
      default: "min-h-touch px-[18px]",
      sm: "min-h-10 px-3.5",
      lg: "min-h-14 px-[18px]",
      icon: "h-touch w-touch",
    },
  },
  defaultVariants: { variant: "default", size: "default" },
});

const buttonTextVariants = cva("text-base font-semibold", {
  variants: {
    variant: {
      default: "text-primary-foreground",
      outline: "text-foreground",
      secondary: "text-secondary-foreground",
      ghost: "text-muted-foreground",
      destructive: "text-destructive-foreground",
    },
  },
  defaultVariants: { variant: "default" },
});

const SPINNER = { default: "#17171B", outline: "#6B6B76", secondary: "#6B6B76", ghost: "#6B6B76", destructive: "#FFFFFF" } as const;

type ButtonProps = Omit<PressableProps, "children"> & VariantProps<typeof buttonVariants> & {
  /** Shows a spinner and stops presses while work is under way. */
  loading?: boolean;
  className?: string;
  children: React.ReactNode;
};

function Button({ className, variant, size, loading = false, disabled, children, ...props }: ButtonProps) {
  const off = Boolean(disabled) || loading;
  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant })}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy: loading }} disabled={off} className={cn(buttonVariants({ variant, size }), off && "opacity-50", className)} {...props}>
        {loading && <ActivityIndicator color={SPINNER[variant ?? "default"]} />}
        {children}
      </Pressable>
    </TextClassContext.Provider>
  );
}

export { Button, buttonTextVariants, buttonVariants };
export type { ButtonProps };
