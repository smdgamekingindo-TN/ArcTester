import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { mobilePalette } from "../design/tokens";
import { accuracyLabel } from "../studyCatalog";

type Overview = {
  practice: {
    completedAttempts: number;
    correct: number;
    incorrect: number;
    unanswered: number;
    accuracy: number | null;
    subjects: { subject: string; seen: number; accuracy: number | null }[];
    trend: { attemptId: number; finishedAt: string; correct: number; total: number }[];
  };
  formalExams: {
    submissions: number;
    graded: number;
    reviewRequired: number;
    score: number;
    maximumScore: number;
    scorePercentage: number | null;
  };
};

type Props = {
  darkMode: boolean;
  api: <T>(path: string, init?: RequestInit) => Promise<T>;
  subjects: string[];
  onPractice: (subject: string) => void;
};

export default function StudyProgress({ darkMode, api, subjects, onPractice }: Props) {
  const c = darkMode ? mobilePalette.dark : mobilePalette.light;
  const [expanded, setExpanded] = useState(false);
  const [revision, setRevision] = useState(0);
  const [report, setReport] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef(api);
  request.current = api;
  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    setReport(null);
    setFailed(false);
    request.current<Overview>("/analytics/overview", {signal: controller.signal}).then(data => {
      if (!Array.isArray(data.practice?.subjects) || !Array.isArray(data.practice?.trend) || !data.formalExams) {
        throw new Error("Invalid progress report");
      }
      if (!controller.signal.aborted) setReport(data);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [expanded, revision]);

  const practice = report?.practice;
  const exams = report?.formalExams;
  return <View style={[styles.panel, { backgroundColor: c.surface, borderColor: c.border }]}>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
      style={[styles.row, {minHeight: 62}]}>
      <MaterialCommunityIcons name="chart-line" size={24} color={c.primary} />
      <Text style={[styles.title, {flex: 1, color: c.text}]}>My progress</Text>
      <MaterialCommunityIcons name={expanded ? "chevron-up" : "chevron-down"} size={22} color={c.muted} />
    </TouchableOpacity>
    {expanded && <View style={{gap: 10, paddingBottom: 14}}>
      {failed ? <Text accessibilityRole="alert" style={{color: c.danger}}>Could not load your progress. Check your connection and retry.</Text>
        : !practice || !exams ? <ActivityIndicator accessibilityLabel="Loading progress" color={c.primary} />
        : <>
          <Text accessibilityRole="header" style={[styles.title, {color: c.text}]}>Practice · {practice.completedAttempts} completed</Text>
          {practice.completedAttempts ? <>
            <Text style={{fontWeight: "800", fontSize: 24, color: c.primary}}>{accuracyLabel(practice.accuracy)}</Text>
            <Text style={{color: c.muted}}>{practice.correct} correct · {practice.incorrect} incorrect · {practice.unanswered} skipped</Text>
            <Text style={{color: c.muted}}>Accuracy counts answered questions only.</Text>
            {practice.subjects.map(row => {
              const enabled = subjects.includes(row.subject);
              return <TouchableOpacity key={row.subject} accessibilityRole={enabled ? "button" : "text"}
                accessibilityHint={enabled ? "Open practice with this subject selected" : undefined}
                disabled={!enabled} onPress={() => onPractice(row.subject)} style={{gap: 7, paddingVertical: 8}}>
                <View style={styles.row}>
                  <Text style={{color: c.text, fontWeight: "600", flex: 1}}>{row.subject} · {row.seen} answered</Text>
                  <Text style={{color: c.muted}}>{accuracyLabel(row.accuracy)}</Text>
                  {enabled && <MaterialCommunityIcons name="chevron-right" size={18} color={c.primary} />}
                </View>
                <View style={{height: 6, borderRadius: 3, backgroundColor: c.border}}>
                  <View style={{height: 6, borderRadius: 3, backgroundColor: c.primary, width: `${(row.accuracy ?? 0) * 100}%`}} />
                </View>
              </TouchableOpacity>;
            })}
            {practice.trend.length > 0 && <Text style={[styles.title, {color: c.text}]}>Recent papers</Text>}
            {practice.trend.slice(-5).reverse().map(item => <View key={item.attemptId} style={styles.row}>
              <Text style={{color: c.muted, flex: 1}}>{new Date(item.finishedAt).toLocaleDateString()}</Text>
              <Text style={{color: c.text}}>{item.correct} of {item.total} correct</Text>
            </View>)}
          </> : <Text style={{color: c.muted}}>Complete your first practice paper to see subject accuracy here.</Text>}
          <Text accessibilityRole="header" style={[styles.title, {marginTop: 8, color: c.text}]}>Formal exams</Text>
          <Text style={{color: c.muted}}>{exams.submissions} submitted · {exams.graded} graded · {exams.reviewRequired} awaiting review</Text>
          {exams.scorePercentage !== null && <Text style={{color: c.text}}>{exams.score} / {exams.maximumScore} marks · {Math.round(exams.scorePercentage)}%</Text>}
        </>}
      {(failed || report) && <TouchableOpacity accessibilityRole="button" onPress={() => setRevision(n => n + 1)}
        style={{minHeight: 46, justifyContent: "center", alignItems: "center", backgroundColor: c.primarySoft, borderRadius: 12}}>
        <Text style={{color: c.primary, fontWeight: "700"}}>{failed ? "Retry" : "Refresh progress"}</Text>
      </TouchableOpacity>}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  panel: {marginTop: 12, borderRadius: 18, borderWidth: 1, paddingHorizontal: 16},
  row: {flexDirection: "row", alignItems: "center", gap: 10},
  title: {fontWeight: "700", fontSize: 16},
});
