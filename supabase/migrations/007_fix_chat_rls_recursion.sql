-- ==============================================================================
-- WildDex - Fix Chat RLS Infinite Recursion (42P17) Migration
-- File: supabase/migrations/007_fix_chat_rls_recursion.sql
--
-- Fixes PostgreSQL 42P17 ("infinite recursion detected in policy for relation
-- \"messages\"" / "conversation_participants") by replacing direct
-- cross-table / self-referential RLS subqueries with SECURITY DEFINER helpers
-- and clearing any legacy recursive policies on chat tables.
--
-- Safe and idempotent to re-run.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.is_conversation_participant(
  p_conversation_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_conversation_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.conversation_participants cp
      WHERE cp.conversation_id = p_conversation_id
        AND cp.user_id = p_user_id
    );
$$;

CREATE OR REPLACE FUNCTION public.can_send_conversation_message(
  p_conversation_id UUID,
  p_sender_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_conversation_id IS NOT NULL
    AND p_sender_id IS NOT NULL
    AND p_sender_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.conversation_participants cp1
      JOIN public.conversation_participants cp2
        ON cp2.conversation_id = cp1.conversation_id
       AND cp2.user_id <> cp1.user_id
      WHERE cp1.conversation_id = p_conversation_id
        AND cp1.user_id = p_sender_id
        AND public.are_mutual_friends(p_sender_id, cp2.user_id)
    );
$$;

REVOKE ALL ON FUNCTION public.is_conversation_participant(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_conversation_participant(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_send_conversation_message(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_send_conversation_message(UUID, UUID) TO authenticated, service_role;

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- Drop any existing policies (including legacy/renamed policies) on chat tables
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('conversations', 'conversation_participants', 'messages')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

CREATE POLICY "Participants can view their conversations"
  ON public.conversations FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(id, auth.uid()));

CREATE POLICY "Participants can view conversation members"
  ON public.conversation_participants FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(conversation_id, auth.uid()));

CREATE POLICY "Participants can view messages"
  ON public.messages FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(conversation_id, auth.uid()));

CREATE POLICY "Mutual friends can send messages"
  ON public.messages FOR INSERT
  TO authenticated
  WITH CHECK (public.can_send_conversation_message(conversation_id, sender_id));

CREATE POLICY "Users can delete own messages"
  ON public.messages FOR DELETE
  TO authenticated
  USING (auth.uid() = sender_id);

NOTIFY pgrst, 'reload schema';
