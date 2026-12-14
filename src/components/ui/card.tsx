import * as React from "react";
import { View, type ViewProps } from "react-native";

import { cn } from "../../lib/utils";

function Card({ className, ...props }: ViewProps) {
  return <View className={cn("rounded-card border border-border bg-card", className)} {...props} />;
}

function CardContent({ className, ...props }: ViewProps) {
  return <View className={cn("gap-1.5 p-3.5", className)} {...props} />;
}

export { Card, CardContent };
