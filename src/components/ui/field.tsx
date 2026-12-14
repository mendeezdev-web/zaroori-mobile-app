import * as React from "react";
import { View } from "react-native";

import { Label } from "./label";
import { Text } from "./text";

/** A label above a control, with an error or a hint under it. */
function Field({ label, error, hint, children }: { label: string; error?: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <View className="gap-1.5">
      <Label>{label}</Label>
      {children}
      {error ? <Text className="text-sm text-destructive">{error}</Text> : hint ? <Text className="text-sm text-muted-foreground">{hint}</Text> : null}
    </View>
  );
}

export { Field };
