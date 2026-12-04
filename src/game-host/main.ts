import { mountGameHost } from "./host";
import { connectGameStory } from "./story-connection";

mountGameHost((port) => connectGameStory(port));
