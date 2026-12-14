import * as React from "react";
import { TextInput, type TextInputProps } from "react-native";

import { cn } from "../../lib/utils";

/** The colour of placeholder text, for fields that cannot take it from a class. */
export const PLACEHOLDER = "#6B6B76";

type InputProps = TextInputProps & { invalid?: boolean };

function Input({ className, invalid = false, ...props }: InputProps) {
  return <TextInput placeholderTextColor={PLACEHOLDER} className={cn("min-h-touch rounded-field border border-input bg-background px-3.5 text-base text-foreground", invalid && "border-destructive", className)} {...props} />;
}

export { Input };
export type { InputProps };
