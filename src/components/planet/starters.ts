import type { PlanetMatch } from "@/lib/types";

/**
 * Conversation starters for a Planet match. Every line is built from real
 * overlaps in the two profiles (shared interests, overlapping free time, the
 * other person's interests); nothing is made up about either person.
 */
const BY_INTEREST: Record<string, string> = {
  gaming: "What are you playing at the moment?",
  football: "Do you play football yourself, or mostly watch? Which team?",
  basketball: "Do you play basketball anywhere near you?",
  music: "What have you been listening to on repeat lately?",
  technology: "Any piece of tech you've been excited about recently?",
  sports: "Which sport do you enjoy most, playing or watching?",
  art: "What kind of art do you make or like looking at?",
  travel: "What's the best place you've travelled to so far?",
  fitness: "What does your usual workout look like?",
  running: "How far do you usually run? Any races coming up?",
  cycling: "Road, mountain or just getting around the city by bike?",
  tennis: "How long have you been playing tennis?",
  volleyball: "Indoor or beach volleyball?",
  esports: "Which esports do you follow or play?",
  photography: "What do you like taking photos of most?",
  movies: "Seen anything good recently? Movie or series?",
  reading: "What are you reading right now?",
  cooking: "What's the dish you're proudest of cooking?",
  dance: "Which dance style do you enjoy most?",
  outdoors: "Favourite place to be outdoors around where you live?",
  "board-games": "Which board game could you play again and again?",
  anime: "Which anime should I watch next?",
  programming: "What are you building at the moment?",
  languages: "Which language are you learning, and how is it going?",
  volunteering: "Where do you volunteer? How did you get into it?",
  science: "Which area of science fascinates you most?",
  fashion: "How would you describe your style?",
  business: "Working on any project or idea of your own?",
  education: "What are you studying or learning at the moment?",
  theater: "Do you act, or love watching plays?",
};

export function conversationStarters(match: PlanetMatch): string[] {
  const out: string[] = [];
  const shared = match.sharedInterests;
  for (const i of shared.slice(0, 2)) {
    out.push(`We both like ${i.name}! ${BY_INTEREST[i.id] ?? "How did you get into it?"}`);
  }
  // The server only adds "availability" when the two of you are free at overlapping times.
  if (match.matchReasons.includes("availability")) {
    out.push("Looks like we're free at similar times. What do you usually get up to then?");
  }
  if (!shared.length && match.other.interests.length) {
    const i = match.other.interests[0];
    out.push(`I saw you're into ${i.name}. ${BY_INTEREST[i.id] ?? "What do you like most about it?"}`);
  }
  if (out.length < 3) out.push("What does a perfect free afternoon look like for you?");
  return out.slice(0, 3);
}
