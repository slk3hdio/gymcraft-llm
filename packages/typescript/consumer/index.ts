import { ActionParser, ObservationRenderer, SessionController, type GameFrame } from "gymcraft-llm"
import { createDefaultOverrides, type Overrides } from "gymcraft-llm/options"

const overrides: Overrides = createDefaultOverrides()
const parser = new ActionParser()
const renderer = new ObservationRenderer()
const frame: GameFrame | undefined = undefined
const controller: SessionController | undefined = undefined
void [overrides, parser, renderer, frame, controller]
