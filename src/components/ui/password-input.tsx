import * as React from "react";
import { Pressable, View } from "react-native";
import { Eye, EyeOff } from "lucide-react-native";

import { cn } from "../../lib/utils";
import { Input, PLACEHOLDER, type InputProps } from "./input";

/** A password field with an eye button that shows or hides what was typed. */
function PasswordInput({ className, ...props }: Omit<InputProps, "secureTextEntry">) {
  const [shown, setShown] = React.useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <View className="justify-center">
      <Input autoCapitalize="none" autoCorrect={false} {...props} secureTextEntry={!shown} className={cn("pr-touch", className)} />
      <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} hitSlop={6} onPress={() => setShown((now) => !now)} className="absolute right-0 h-touch w-touch items-center justify-center active:opacity-60">
        <Icon size={22} color={PLACEHOLDER} />
      </Pressable>
    </View>
  );
}

export { PasswordInput };
