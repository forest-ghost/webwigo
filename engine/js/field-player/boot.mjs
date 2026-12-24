// The optional presentation reads local PNG attachments. Explorer owns
// navigation, movement, commands, checkpointing and the message queue.
import "./field-media.js";
import {attachFieldPlayer} from "./player-ui.js";

attachFieldPlayer(document);
