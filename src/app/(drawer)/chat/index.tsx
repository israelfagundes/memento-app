import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { ChatScreen } from '@/ui/ChatScreen';

export default function NewChat() {
  // Remonta a cada foco: "Nova conversa" sempre começa vazia.
  const [key, setKey] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setKey((k) => k + 1);
    }, []),
  );
  return <ChatScreen key={key} conversationId={null} />;
}
