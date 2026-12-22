import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '@tupa/app-web/settings';

export const Route = createFileRoute('/settings')({
  component: () => (
    <div className="page">
      <SettingsPage />
    </div>
  ),
});
