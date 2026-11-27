import { useLocalSearchParams } from 'expo-router';

import { ChatScreen } from '@/ui/ChatScreen';

export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ChatScreen key={id} conversationId={id} />;
}
