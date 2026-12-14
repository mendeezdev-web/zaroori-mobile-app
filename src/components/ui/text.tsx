import * as React from "react";
import { Text as RNText, type TextProps } from "react-native";

import { cn } from "../../lib/utils";

/** Lets a parent such as a button set the look of the text inside it. */
export const TextClassContext = React.createContext<string | undefined>(undefined);

export function Text({ className, ...props }: TextProps) {
  const inherited = React.useContext(TextClassContext);
  return <RNText className={cn("text-base text-foreground", inherited, className)} {...props} />;
}
