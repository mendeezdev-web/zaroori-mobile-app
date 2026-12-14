import * as React from "react";
import { type TextProps } from "react-native";

import { cn } from "../../lib/utils";
import { Text } from "./text";

function Label({ className, ...props }: TextProps) {
  return <Text className={cn("text-sm font-semibold text-foreground", className)} {...props} />;
}

export { Label };
