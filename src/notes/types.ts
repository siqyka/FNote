export type Note = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  created_at: number;
  updated_at: number;
  category_id: string | null;
  order: number;
};
