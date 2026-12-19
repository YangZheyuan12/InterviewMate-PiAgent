import { Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/app-layout";
import { CandidateProfilePage } from "./pages/candidate-profile-page";
import { DashboardPage } from "./pages/dashboard-page";
import { InterviewReportPage } from "./pages/interview-report-page";
import { InterviewRoomPage } from "./pages/interview-room-page";
import { InterviewSetupPage } from "./pages/interview-setup-page";
import { KnowledgeBasePage } from "./pages/knowledge-base-page";
import { LearningDashboardPage } from "./pages/learning-dashboard-page";

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="profile" element={<CandidateProfilePage />} />
        <Route path="interviews/new" element={<InterviewSetupPage />} />
        <Route path="interviews/:id" element={<InterviewRoomPage />} />
        <Route path="interviews/:id/report" element={<InterviewReportPage />} />
        <Route path="knowledge" element={<KnowledgeBasePage />} />
        <Route path="learning" element={<LearningDashboardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
