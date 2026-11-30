import React, { useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Pressable, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

type StudentTab = "home" | "practice" | "exams" | "learn" | "profile" | "settings" | "security";
type ParentGroup = "exams" | "account";
type Props = {
  activeTab: StudentTab;
  onSelect: (tab: StudentTab) => void;
  darkMode: boolean;
  reduceMotion: boolean;
};

function parentFor(tab: StudentTab): "home" | ParentGroup | "learn" {
  if (tab === "practice" || tab === "exams") return "exams";
  if (tab === "profile" || tab === "settings" || tab === "security") return "account";
  return tab;
}

export default function ArcDock({ activeTab, onSelect, darkMode, reduceMotion }: Props) {
  const [open, setOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState<ParentGroup | null>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const submenuProgress = useRef(new Animated.Value(0)).current;
  const { width } = useWindowDimensions();
  const dockWidth = Math.min(width - 16, 360);
  const surface = darkMode ? "#101b2d" : "#f8fbff";
  const foreground = darkMode ? "#e6f3ff" : "#17243a";
  const muted = darkMode ? "#91a6bf" : "#64748b";
  const accent = "#38bdf8";
  const activeParent = activeGroup ?? parentFor(activeTab);

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(open ? 1 : 0);
      return;
    }
    Animated.spring(progress, {
      toValue: open ? 1 : 0,
      damping: 18,
      stiffness: 190,
      mass: 0.72,
      useNativeDriver: true,
    }).start();
  }, [open, progress, reduceMotion]);

  useEffect(() => {
    if (reduceMotion) {
      submenuProgress.setValue(activeGroup ? 1 : 0);
      return;
    }
    Animated.spring(submenuProgress, {
      toValue: activeGroup ? 1 : 0,
      damping: 17,
      stiffness: 205,
      mass: 0.68,
      useNativeDriver: true,
    }).start();
  }, [activeGroup, submenuProgress, reduceMotion]);

  useEffect(() => {
    if (!open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (activeGroup) {
        setActiveGroup(null);
      } else {
        setOpen(false);
      }
      return true;
    });
    return () => subscription.remove();
  }, [open, activeGroup]);

  const close = () => {
    setActiveGroup(null);
    setOpen(false);
  };

  const toggleGroup = (group: ParentGroup) => {
    setActiveGroup(current => current === group ? null : group);
  };

  const selectTab = (tab: StudentTab) => {
    onSelect(tab);
    close();
  };

  const renderButton = (
    item: { id: StudentTab | "account"; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; position: StyleProp<ViewStyle> },
    selected: boolean,
    onPress: () => void,
    compact = false,
  ) => (
    <Pressable
      key={item.id}
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        compact && styles.compactActionButton,
        {
          backgroundColor: selected
            ? (darkMode ? "rgba(34,211,238,0.22)" : "rgba(14,165,233,0.16)")
            : (darkMode ? "rgba(14,31,52,0.94)" : "rgba(248,251,255,0.96)"),
          borderColor: selected ? "#67e8f9" : (darkMode ? "rgba(125,190,232,0.48)" : "rgba(14,116,180,0.30)"),
          shadowColor: selected ? "#22d3ee" : "#0ea5e9",
        },
        item.position,
        pressed && styles.pressed,
      ]}
    >
      <MaterialCommunityIcons name={item.icon} size={compact ? 19 : 21} color={selected ? accent : muted} />
      <Text numberOfLines={1} style={[styles.actionLabel, compact && styles.compactLabel, { color: selected ? accent : foreground }]}>
        {item.label}
      </Text>
      {selected ? <View style={styles.activeDot} /> : null}
    </Pressable>
  );

  const parentButtons = mainItems.map(item => {
    const selected = activeParent === item.id;
    return (
      <Animated.View
        key={item.id}
        pointerEvents={open ? "auto" : "none"}
        style={[
          styles.animatedAction,
          item.position,
          {
            opacity: progress,
            transform: [
              { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [48, 0] }) },
              { scale: progress.interpolate({ inputRange: [0, 0.75, 1], outputRange: [0.68, 1.06, 1] }) },
            ],
          },
        ]}
      >
        {renderButton(item, selected, () => {
          if (item.id === "exams" || item.id === "account") toggleGroup(item.id);
          else selectTab(item.id);
        })}
      </Animated.View>
    );
  });

  const childItems = activeGroup === "exams" ? examItems : activeGroup === "account" ? accountItems : [];
  const childButtons = childItems.map(item => (
    <Animated.View
      key={item.id}
      pointerEvents={open && !!activeGroup ? "auto" : "none"}
      style={[
        styles.animatedAction,
        item.position,
        {
          opacity: submenuProgress,
          transform: [
            { translateY: submenuProgress.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) },
            { scale: submenuProgress.interpolate({ inputRange: [0, 0.75, 1], outputRange: [0.78, 1.05, 1] }) },
          ],
        },
      ]}
    >
      {renderButton(item, activeTab === item.id, () => selectTab(item.id), true)}
    </Animated.View>
  ));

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

      <View pointerEvents="box-none" style={[styles.dockArea, { width: dockWidth }]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.dome,
            { width: dockWidth, backgroundColor: surface, borderColor: darkMode ? "rgba(103,232,249,0.42)" : "rgba(14,165,233,0.32)" },
            {
              opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }),
              transform: [
                { scaleX: progress.interpolate({ inputRange: [0, 1], outputRange: [0.30, 1] }) },
                { scaleY: progress.interpolate({ inputRange: [0, 1], outputRange: [0.34, 1] }) },
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [64, 0] }) },
              ],
            },
          ]}
        />

        {parentButtons}
        {childButtons}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? (activeGroup ? "Back to main navigation" : "Close navigation") : "Open navigation"}
          accessibilityHint="Opens Dashboard, Exams, Lessons and Account navigation"
          accessibilityState={{ expanded: open }}
          onPress={() => {
            if (!open) setOpen(true);
            else if (activeGroup) setActiveGroup(null);
            else setOpen(false);
          }}
          style={({ pressed }) => [
            styles.coreButton,
            { backgroundColor: darkMode ? "#0b1728" : "#ffffff", borderColor: "#67e8f9" },
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.coreGlow} />
          <MaterialCommunityIcons name={!open ? "apps" : activeGroup ? "arrow-left" : "close"} size={31} color={accent} />
          <Text style={[styles.coreLabel, { color: foreground }]}>{!open ? "ARC DOCK" : activeGroup ? "BACK" : "CLOSE"}</Text>
          <View style={styles.coreIndicator} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(2, 8, 23, 0.16)" },
  dockArea: { position: "absolute", left: 0, right: 0, bottom: 0, height: 236, alignSelf: "center", alignItems: "center", justifyContent: "flex-end" },
  dome: {
    position: "absolute",
    height: 220,
    bottom: -110,
    borderTopLeftRadius: 190,
    borderTopRightRadius: 190,
    borderWidth: 1.4,
    borderBottomWidth: 0,
    shadowColor: "#0ea5e9",
    shadowOpacity: 0.24,
    shadowRadius: 25,
    shadowOffset: { width: 0, height: -5 },
    elevation: 16,
  },
  animatedAction: { position: "absolute", width: "33%", height: 76, alignItems: "stretch" },
  actionButton: {
    flex: 1,
    borderWidth: 1.4,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingTop: 5,
    gap: 3,
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 8,
  },
  compactActionButton: { borderRadius: 18, paddingTop: 3 },
  actionLabel: { fontSize: 10, fontWeight: "800", letterSpacing: 0.1 },
  compactLabel: { fontSize: 9.5 },
  activeDot: { position: "absolute", top: 4, width: 5, height: 5, borderRadius: 3, backgroundColor: "#67e8f9" },
  dashboardPosition: { left: "0%", bottom: 4 },
  examsPosition: { left: "15%", bottom: 78, width: "30%" },
  lessonsPosition: { right: "15%", bottom: 78, width: "30%" },
  accountPosition: { right: "0%", bottom: 4 },
  outerLeft: { left: "1%", bottom: 150, width: "48%", height: 58 },
  outerRight: { right: "1%", bottom: 150, width: "48%", height: 58 },
  accountLeft: { left: "1%", bottom: 150, width: "31%", height: 58 },
  accountCenter: { left: "34.5%", bottom: 150, width: "31%", height: 58 },
  accountRight: { right: "1%", bottom: 150, width: "31%", height: 58 },
  coreButton: {
    position: "absolute",
    bottom: 3,
    width: 110,
    height: 82,
    borderRadius: 42,
    borderWidth: 1.7,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 4,
    shadowColor: "#0ea5e9",
    shadowOpacity: 0.5,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 0 },
    elevation: 15,
  },
  coreGlow: { ...StyleSheet.absoluteFillObject, borderRadius: 42, backgroundColor: "rgba(34,211,238,0.08)" },
  coreLabel: { fontSize: 7.5, fontWeight: "900", letterSpacing: 1.2, marginTop: -1 },
  coreIndicator: { position: "absolute", bottom: 5, width: 20, height: 2.5, borderRadius: 3, backgroundColor: "#67e8f9" },
  pressed: { transform: [{ scale: 0.94 }] },
});


const mainItems = [
  { id: "home" as const, label: "Dashboard", icon: "view-dashboard-outline" as const, position: styles.dashboardPosition },
  { id: "exams" as const, label: "Exams", icon: "clipboard-text-outline" as const, position: styles.examsPosition },
  { id: "learn" as const, label: "Lessons", icon: "book-open-page-variant" as const, position: styles.lessonsPosition },
  { id: "account" as const, label: "Account", icon: "account-circle-outline" as const, position: styles.accountPosition },
];

const examItems = [
  { id: "practice" as const, label: "Practice", icon: "pencil-box-multiple-outline" as const, position: styles.outerLeft },
  { id: "exams" as const, label: "Assigned Exams", icon: "clipboard-check-outline" as const, position: styles.outerRight },
];

const accountItems = [
  { id: "profile" as const, label: "Profile", icon: "account-outline" as const, position: styles.accountLeft },
  { id: "settings" as const, label: "Settings", icon: "cog-outline" as const, position: styles.accountCenter },
  { id: "security" as const, label: "Security", icon: "shield-lock-outline" as const, position: styles.accountRight },
];

