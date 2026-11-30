import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

type StudentTab = "home" | "practice" | "exams" | "learn" | "profile" | "settings" | "security";
type DockGroup = "exams" | "account";
type DockItem = {
  id: StudentTab | DockGroup;
  label: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  angle: number;
};

type Props = {
  activeTab: StudentTab;
  onSelect: (tab: StudentTab) => void;
  darkMode: boolean;
  reduceMotion: boolean;
};

const mainItems: DockItem[] = [
  { id: "home", label: "Home", icon: "view-dashboard-outline", angle: 180 },
  { id: "exams", label: "Exams", icon: "clipboard-text-outline", angle: 240 },
  { id: "learn", label: "Learn", icon: "book-open-page-variant-outline", angle: 300 },
  { id: "account", label: "Account", icon: "account-circle-outline", angle: 360 },
];

const submenuItems: Record<DockGroup, DockItem[]> = {
  exams: [
    { id: "practice", label: "Practice", icon: "pencil-box-multiple-outline", angle: 225 },
    { id: "exams", label: "Assigned", icon: "clipboard-check-outline", angle: 315 },
  ],
  account: [
    { id: "profile", label: "Profile", icon: "account-outline", angle: 210 },
    { id: "settings", label: "Settings", icon: "cog-outline", angle: 270 },
    { id: "security", label: "Security", icon: "shield-lock-outline", angle: 330 },
  ],
};

const activeGroupFor = (tab: StudentTab): DockGroup | null => {
  if (tab === "practice" || tab === "exams") return "exams";
  if (tab === "profile" || tab === "settings" || tab === "security") return "account";
  return null;
};

export default function ArcDock({ activeTab, onSelect, darkMode, reduceMotion }: Props) {
  const [open, setOpen] = useState(false);
  const [submenu, setSubmenu] = useState<DockGroup | null>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const submenuProgress = useRef(new Animated.Value(0)).current;
  const { width: screenWidth } = useWindowDimensions();

  const surface = darkMode ? "#101b2d" : "#f8fbff";
  const foreground = darkMode ? "#e6f3ff" : "#17243a";
  const muted = darkMode ? "#91a6bf" : "#64748b";
  const accent = "#38bdf8";
  const dockWidth = Math.min(screenWidth * 0.96, 380);
  const mainRadius = Math.min(screenWidth * 0.38, 145);
  const subRadius = Math.min(screenWidth * 0.465, 176);
  const closeWidth = Math.min(screenWidth * 0.44, 168);
  const closeHeight = closeWidth / 2;

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(open ? 1 : 0);
      return;
    }
    Animated.spring(progress, {
      toValue: open ? 1 : 0,
      damping: 18,
      stiffness: 185,
      mass: 0.74,
      useNativeDriver: true,
    }).start();
  }, [open, progress, reduceMotion]);

  useEffect(() => {
    if (reduceMotion) {
      submenuProgress.setValue(submenu ? 1 : 0);
      return;
    }
    Animated.spring(submenuProgress, {
      toValue: submenu ? 1 : 0,
      damping: 17,
      stiffness: 190,
      mass: 0.7,
      useNativeDriver: true,
    }).start();
  }, [submenu, submenuProgress, reduceMotion]);

  useEffect(() => {
    if (!open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (submenu) {
        setSubmenu(null);
        return true;
      }
      setOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [open, submenu]);

  const close = () => {
    setSubmenu(null);
    setOpen(false);
  };

  const selectTab = (tab: StudentTab) => {
    onSelect(tab);
    close();
  };

  const openGroup = (group: DockGroup) => {
    setSubmenu((current) => current === group ? null : group);
  };

  const renderArcItem = (item: DockItem, isSubmenu: boolean) => {
    const isGroup = item.id === "exams" || item.id === "account";
    const selected = isSubmenu
      ? activeTab === item.id
      : (isGroup ? activeGroupFor(activeTab) === item.id : activeTab === item.id);
    const angle = item.angle * Math.PI / 180;
    const radius = isSubmenu ? subRadius : mainRadius;
    const itemSize = isSubmenu ? 62 : 66;
    const left = screenWidth / 2 + Math.cos(angle) * radius - itemSize / 2;
    const bottom = Math.max(12, Math.sin(angle) * radius + 12);
    const animation = isSubmenu ? submenuProgress : progress;
    const opacity = animation.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, 1] });
    const scale = animation.interpolate({ inputRange: [0, 0.72, 1], outputRange: [0.55, 1.06, 1] });
    const translateY = animation.interpolate({ inputRange: [0, 1], outputRange: [36, 0] });

    return (
      <Animated.View
        key={item.id}
        pointerEvents={open && (isSubmenu ? Boolean(submenu) : !submenu) ? "auto" : "none"}
        style={[
          styles.itemPosition,
          { left, bottom, width: itemSize, height: itemSize, opacity, transform: [{ translateY }, { scale }] },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isGroup ? item.label + " submenu" : item.label}
          accessibilityHint={isGroup ? "Opens related navigation destinations" : "Navigates to " + item.label}
          accessibilityState={{ selected, expanded: isGroup ? submenu === item.id : undefined }}
          onPress={() => {
            if (isGroup) openGroup(item.id as DockGroup);
            else selectTab(item.id as StudentTab);
          }}
          style={({ pressed }) => [
            styles.arcItem,
            selected && styles.arcItemSelected,
            pressed && styles.arcItemPressed,
            { backgroundColor: selected ? (darkMode ? "rgba(34,211,238,0.2)" : "rgba(14,165,233,0.15)") : "transparent" },
          ]}
        >
          <MaterialCommunityIcons name={item.icon} size={isSubmenu ? 22 : 23} color={selected ? accent : muted} />
          <Text numberOfLines={1} style={[styles.arcLabel, { color: selected ? accent : foreground }]}>{item.label}</Text>
          {selected ? <View style={styles.activeDot} /> : null}
        </Pressable>
      </Animated.View>
    );
  };

  const currentGroup = submenu === "exams" ? "EXAMS · PRACTICE OR ASSIGNED" : submenu === "account" ? "ACCOUNT · PROFILE, SETTINGS OR SECURITY" : "STUDENT NAVIGATION";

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

      <View pointerEvents="box-none" style={[styles.dockArea, { height: 230 }]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.dome,
            {
              width: dockWidth,
              height: dockWidth,
              bottom: -dockWidth / 2,
              backgroundColor: surface,
              borderColor: darkMode ? "rgba(103,232,249,0.34)" : "rgba(14,165,233,0.28)",
              opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
              transform: [
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) },
              ],
            },
          ]}
        />

        <Animated.View
          pointerEvents="none"
          style={[
            styles.expandedDome,
            {
              width: Math.min(screenWidth, 400),
              height: Math.min(screenWidth, 400),
              bottom: -Math.min(screenWidth, 400) / 2,
              borderColor: darkMode ? "rgba(103,232,249,0.48)" : "rgba(14,165,233,0.4)",
              opacity: submenuProgress,
            },
          ]}
        />

        <View pointerEvents="none" style={styles.arcGuide} />
        <View pointerEvents="none" style={[styles.arcGuide, styles.outerArcGuide, { width: subRadius * 2 + 8, height: subRadius * 2 + 8, bottom: -subRadius - 4 }]} />

        {mainItems.map((item) => renderArcItem(item, false))}
        {submenu ? submenuItems[submenu].map((item) => renderArcItem(item, true)) : null}

        <Animated.Text
          pointerEvents="none"
          style={[
            styles.menuHint,
            { color: foreground, opacity: progress },
          ]}
        >
          {currentGroup}
        </Animated.Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? "Close navigation" : "Open navigation"}
          accessibilityHint="Opens the semicircular student navigation"
          accessibilityState={{ expanded: open }}
          onPress={() => {
            if (open && submenu) setSubmenu(null);
            else if (open) close();
            else setOpen(true);
          }}
          style={({ pressed }) => [
            open
              ? [styles.closeButton, { width: closeWidth, height: closeHeight, backgroundColor: darkMode ? "#16324f" : "#eaf6ff" }]
              : [styles.openButton, { backgroundColor: darkMode ? "#0b1728" : "#ffffff" }],
            pressed && styles.pressed,
          ]}
        >
          {open ? (
            <Text style={[styles.closeText, { color: accent }]}>CLOSE ×</Text>
          ) : (
            <MaterialCommunityIcons name="apps" size={25} color={accent} />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(2, 8, 23, 0.16)" },
  dockArea: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "flex-end" },
  dome: {
    position: "absolute",
    alignSelf: "center",
    borderRadius: 500,
    borderWidth: 1.2,
    shadowColor: "#0ea5e9",
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -5 },
    elevation: 14,
  },
  expandedDome: {
    position: "absolute",
    alignSelf: "center",
    borderRadius: 500,
    borderWidth: 1.2,
    backgroundColor: "rgba(18, 43, 68, 0.32)",
  },
  arcGuide: {
    position: "absolute",
    alignSelf: "center",
    width: 286,
    height: 286,
    bottom: -143,
    borderRadius: 160,
    borderWidth: 1,
    borderColor: "rgba(147,197,253,0.12)",
  },
  outerArcGuide: { backgroundColor: "transparent", borderColor: "rgba(147,197,253,0.16)", borderStyle: "dashed" },
  itemPosition: { position: "absolute", alignItems: "center", justifyContent: "center" },
  arcItem: {
    width: "100%",
    height: "100%",
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
    gap: 3,
  },
  arcItemSelected: { borderWidth: 1, borderColor: "rgba(56,189,248,0.52)" },
  arcItemPressed: { transform: [{ scale: 0.94 }] },
  arcLabel: { fontSize: 9, fontWeight: "800", letterSpacing: 0.05, textAlign: "center" },
  activeDot: { position: "absolute", top: 3, width: 4, height: 4, borderRadius: 2, backgroundColor: "#67e8f9" },
  menuHint: { position: "absolute", top: 7, fontSize: 7, fontWeight: "900", letterSpacing: 1.2, textAlign: "center" },
  openButton: {
    position: "absolute",
    bottom: 10,
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    borderColor: "rgba(56,189,248,0.76)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0ea5e9",
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
    elevation: 12,
  },
  closeButton: {
    position: "absolute",
    bottom: 0,
    borderTopLeftRadius: 100,
    borderTopRightRadius: 100,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderWidth: 1.4,
    borderBottomWidth: 0,
    borderColor: "rgba(56,189,248,0.72)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0ea5e9",
    shadowOpacity: 0.34,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -4 },
    elevation: 13,
  },
  closeText: { fontSize: 10, fontWeight: "900", letterSpacing: 1.1, marginTop: 16 },
  pressed: { opacity: 0.9 },
});
