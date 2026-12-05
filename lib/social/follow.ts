export type FollowLabel = "Friends" | "Following" | "Follow back" | "Follow";

export function followLabel(following: boolean, followsYou: boolean): FollowLabel {
  if (following && followsYou) return "Friends";
  if (following) return "Following";
  if (followsYou) return "Follow back";
  return "Follow";
}
