import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { SettingsLink } from '@tupa/app-web/settings';

export const Route = createFileRoute('/settings')({
  component: function Settings() {
    return <SettingsLink navigate={useNavigate()} />;
  },
});
