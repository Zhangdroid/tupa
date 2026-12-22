import { Button, HoldButton, IconButton } from '@tupa/controls';
import type { AssistantConversationSummary } from '@tupa/schemas/assistant';
import { useEffect, useState } from 'react';
import { useAssistantContext } from './context';

export const Earlier = ({
  onBack,
  onChoose,
}: {
  onBack: () => void;
  onChoose: (conversation: AssistantConversationSummary) => void;
}) => {
  const { client, conversation, language, text } = useAssistantContext();
  const [items, setItems] = useState<AssistantConversationSummary[]>();
  const [failed, setFailed] = useState(false);
  const [removing, setRemoving] = useState<string>();
  useEffect(() => {
    let current = true;
    client.assistant.conversations().then(
      (found) => current && setItems(found),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [client]);
  const remove = async (id: string) => {
    try {
      await client.assistant.remove(id);
    } catch {
      setFailed(true);
      return;
    }
    if (conversation.state.id === id) conversation.reset();
    setItems((now) => now?.filter((item) => item.id !== id));
  };
  return (
    <div className="ts-earlier">
      <p className="ts-quiet" role="status">
        {failed ? text.offline : !items ? text.loading : items.length ? '' : text.noConversations}
      </p>
      <ul>
        {items?.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => onChoose(item)}>
              <span>{item.title}</span>
              <small>
                {new Date(item.updatedAt).toLocaleDateString(language, {
                  month: 'short',
                  day: 'numeric',
                })}
              </small>
            </button>
            {removing === item.id ? (
              <HoldButton onConfirm={() => void remove(item.id)}>{text.removeHold}</HoldButton>
            ) : (
              <IconButton
                icon="trash"
                variant="ghost"
                label={`${text.remove}: ${item.title}`}
                onClick={() => setRemoving(item.id)}
              />
            )}
          </li>
        ))}
      </ul>
      <Button onClick={onBack}>{text.back}</Button>
    </div>
  );
};
