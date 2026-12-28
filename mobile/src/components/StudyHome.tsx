import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { mobilePalette } from "../design/tokens";

type Destination = "practice" | "exams" | "learn";
const destinations = [
  { id: "practice", label: "Practice", icon: "pencil-outline", detail: "Choose subjects, topics and time" },
  { id: "exams", label: "Exams", icon: "clipboard-text-outline", detail: "Assigned exams and saved sets" },
  { id: "learn", label: "Learn", icon: "book-open-page-variant-outline", detail: "Lessons, downloads and concepts" },
] as const;

export function StudyHome({ darkMode, open }: { darkMode: boolean; open: (page: Destination) => void }) {
  const colors = darkMode ? mobilePalette.dark : mobilePalette.light;
  return <View style={[styles.panel, { borderColor: colors.border, backgroundColor: colors.surface }]}>
    {destinations.map(({id, label, icon, detail}, index) =>
      <TouchableOpacity key={id} accessibilityRole="button" accessibilityLabel={label + ". " + detail}
        onPress={() => open(id)} style={[styles.link, { borderColor: colors.border, borderTopWidth: index ? 1 : 0 }]}>
        <View style={[styles.badge, { backgroundColor: colors.primarySoft }]}>
          <MaterialCommunityIcons name={icon} size={23} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700" }}>{label}</Text>
          <Text style={{ color: colors.muted, fontSize: 13, marginTop: 3 }}>{detail}</Text>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={22} color={colors.muted} />
      </TouchableOpacity>)}
  </View>;
}

export function StudyTabs({ darkMode, concepts, select }: {
  darkMode: boolean; concepts: boolean; select: (value: boolean) => void;
}) {
  const colors = darkMode ? mobilePalette.dark : mobilePalette.light;
  return <View style={[styles.tabs, { backgroundColor: colors.surfaceRaised }]}>
    {["Lessons", "Concepts"].map((label, index) => {
      const active = concepts === (index === 1);
      return <TouchableOpacity key={label} accessibilityRole="tab" accessibilityState={{ selected: active }}
        onPress={() => select(index === 1)}
        style={[styles.tab, active && { backgroundColor: colors.primarySoft }]}>
        <Text style={{ color: active ? colors.primary : colors.muted, fontWeight: "700" }}>{label}</Text>
      </TouchableOpacity>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  panel: { paddingHorizontal: 16, marginTop: 14, borderWidth: 1, borderRadius: 20 },
  link: { flexDirection: "row", gap: 12, paddingVertical: 14, alignItems: "center" },
  badge: { height: 42, width: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  tabs: { flexDirection: "row", borderRadius: 16, padding: 4 },
  tab: { flex: 1, minHeight: 46, padding: 8, alignItems: "center", justifyContent: "center", borderRadius: 12 },
});
