---
name: Ask inside the apps
title: Ask *Tupa* | about *your own life*
lead: An assistant that knows *what you keep*. You choose the model, and it writes *nothing* before you agree.
about: The assistant in every web app, with your own key
---

## Turn it on {#on}

In the settings of any web app, open **Assistant** and choose who answers:

| Choice   | What it needs                                 |
| -------- | --------------------------------------------- |
| Claude   | An API key from Anthropic                     |
| OpenAI   | An API key                                    |
| DeepSeek | An API key                                    |
| Your own | The address of a model, for example in Ollama |

Then it appears at the top right, next to your picture. Until then no app shows it. The iPhone app doesn’t have it yet.

An API key is not the same as a subscription to Claude or ChatGPT. The provider charges your account for each question.

## A model of your own {#own}

Ollama and programs with the same interface as OpenAI work, if the model can use tools. Only the owner of the server can enter an address. It must be on the same computer as the server, such as `http://127.0.0.1:11434`, or use HTTPS.

With a model on your own computer, nothing you ask leaves it. Small models are slower and leave out more.

## Ask {#ask}

> What comes next on my trip?

> What did we spend so far?

> Plan a trip with me

It reads what it needs from everything you keep. When it wants to change a trip, it shows you a list. Nothing is saved until you choose **Save all**, and **Undo all** takes it back. For now it can write only into Trip.

## Who sees your questions {#private}

Your questions, and the records needed to answer them, go to the provider that you chose. Tupa gets nothing. The key is encrypted on your server and is never shown again. Your conversations stay on your server until you delete them, and nobody else there can read them.
