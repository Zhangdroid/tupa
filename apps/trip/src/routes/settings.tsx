import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '@tupa/app-web/settings';
import { WorldCredits } from '@tupa/app-web/world';

export const Route = createFileRoute('/settings')({
  component: () => (
    <div className="page">
      <SettingsPage />
      <WorldCredits />
    </div>
  ),
});
