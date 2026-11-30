import React, { useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

type StudentTab = "home" | "practice" | "exams" | "learn" | "profile" | "settings" | "security";
type Props = {
  activeTab: StudentTab;
  onSelect: (tab: StudentTab) => void;
  darkMode: boolean;
  reduceMotion: boolean;
};

const tabs: { id: StudentTab; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
  { id: "home", label: "Home", icon: "view-dashboard" },
  { id: "practice", label: "Practice", icon: "pencil-box-multiple" },
  { id: "exams", label: "Exams", icon: "clipboard-text-outline" },
  { id: "learn", label: "Learn", icon: "book-open-page-variant" },
  { id: "settings", label: "Settings", icon: "cog-outline" },
  { id: "profile", label: "Account", icon: "account-circle-outline" },
];

const arcLift = [0, -17, -25, -25, -17, 0];

export default function ArcDock({ activeTab, onSelect, darkMode, reduceMotion }: Props) {
  const [open, setOpen] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const surface = darkMode ? "#101b2d" : "#f8fbff";
  const foreground = darkMode ? "#e6f3ff" : "#17243a";
  const muted = darkMode ? "#91a6bf" : "#64748b";
  const accent = "#38bdf8";

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(open ? 1 : 0);
      return;
    }
    Animated.spring(progress, {
      toValue: open ? 1 : 0,
      damping: 17,
      stiffness: 190,
      mass: 0.72,
      useNativeDriver: true,
    }).start();
  }, [open, progress, reduceMotion]);

  useEffect(() => {
    if (!open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [open]);

  const close = () => setOpen(false);

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close navigation menu"
          onPress={close}
          style={styles.scrim}
        />
      ) : null}

      <View pointerEvents="box-none" style={styles.dockArea}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.dome,
            { backgroundColor: surface, borderColor: darkMode ? "rgba(103,232,249,0.34)" : "rgba(14,165,233,0.25)" },
            {
              opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }),
              transform: [
                { scaleX: progress.interpolate({ inputRange: [0, 1], outputRange: [0.34, 1] }) },
                { scaleY: progress.interpolate({ inputRange: [0, 1], outputRange: [0.36, 1] }) },
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [58, 0] }) },
              ],
            },
          ]}
        />

        <View pointerEvents="box-none" style={styles.itemsRow}>
          {tabs.map((tab, index) => {
            const selected = activeTab === tab.id;
            const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [54, arcLift[index]] });
            const scale = progress.interpolate({ inputRange: [0, 0.72, 1], outputRange: [0.35, 1.08, 1] });
            const opacity = progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, 1] });
            return (
              <Animated.View
                key={tab.id}
                pointerEvents={open ? "auto" : "none"}
                style={[styles.itemSlot, { opacity, transform: [{ translateY }, { scale }] }]}
              >
                <Pressable
                  accessibilityRole="tab"
                  accessibilityLabel={tab.label}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    onSelect(tab.id);
                    close();
                  }}
                  style={[
                    styles.tabButton,
                    selected && styles.tabButtonActive,
                    { backgroundColor: selected ? (darkMode ? "rgba(34,211,238,0.18)" : "rgba(14,165,233,0.12)") : "transparent" },
                  ]}
                >
                  <MaterialCommunityIcons name={tab.icon} size={23} color={selected ? accent : muted} />
                  <Text numberOfLines={1} style={[styles.tabLabel, { color: selected ? accent : foreground }]}>{tab.label}</Text>
                  {selected ? <View style={styles.activeDot} /> : null}
                </Pressable>
              </Animated.View>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? "Close navigation" : "Open navigation"}
          accessibilityHint="Opens the Arc Dock with Home, Practice, Exams, Learn, Settings and Account"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(value => !value)}
          style={({ pressed }) => [styles.coreButton, { backgroundColor: darkMode ? "#0b1728" : "#ffffff" }, pressed && styles.pressed]}
        >
          <View style={styles.coreGlow} />
          <MaterialCommunityIcons name={open ? "close" : "apps"} size={27} color={accent} />
          <View style={styles.coreIndicator} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(2, 8, 23, 0.14)" },
  dockArea: { position: "absolute", left: 0, right: 0, bottom: 0, height: 174, alignItems: "center", justifyContent: "flex-end" },
  dome: {
    position: "absolute",
    width: 350,
    maxWidth: "112%",
    height: 178,
    bottom: -88,
    borderRadius: 180,
    borderWidth: 1,
    borderTopWidth: 1.5,
    shadowColor: "#0ea5e9",
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -5 },
    elevation: 16,
  },
  itemsRow: { position: "absolute", left: 2, right: 2, bottom: 58, height: 72, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-evenly" },
  itemSlot: { width: "16.4%", alignItems: "center", justifyContent: "center" },
  tabButton: { width: "100%", minHeight: 58, borderRadius: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 1, paddingTop: 6, gap: 3 },
  tabButtonActive: { borderWidth: 1, borderColor: "rgba(56,189,248,0.48)" },
  tabLabel: { fontSize: 9, fontWeight: "700", letterSpacing: 0.1 },
  activeDot: { position: "absolute", top: 3, width: 4, height: 4, borderRadius: 2, backgroundColor: "#67e8f9" },
  coreButton: {
    position: "absolute",
    bottom: 12,
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    borderColor: "rgba(56,189,248,0.72)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0ea5e9",
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
    elevation: 12,
  },
  coreGlow: { ...StyleSheet.absoluteFillObject, borderRadius: 29, backgroundColor: "rgba(34,211,238,0.07)" },
  coreIndicator: { position: "absolute", bottom: 7, width: 13, height: 2, borderRadius: 2, backgroundColor: "#67e8f9" },
  pressed: { transform: [{ scale: 0.94 }] },
});
