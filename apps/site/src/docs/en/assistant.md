---
name: Ask inside the apps
title: Ask *Tupa* | about *your own life*
lead: An assistant that knows *what you keep*. You choose the model, and it writes *nothing* before you agree.
thing: phone
about: The assistant in every web app, with your own key or a small free model
---

## Turn it on {#on}

![The assistant in the settings, with a choice of provider and a field for the key](beside:assistant-setup)

In the settings of any web app, open **Assistant** and choose who answers. Claude, OpenAI and DeepSeek need **an API key**. A model of your own needs its address.

Then it appears at the top right, next to your picture. Until then no app shows it. It is the same on the iPhone.

An API key is not the same as a subscription to Claude or ChatGPT. The provider charges your account for each question.

## Without a key {#small}

A server on Cloudflare can bring a small model along. The owner turns it on, and then the assistant answers everyone there without a key. Before your first question it says what Cloudflare receives, and nothing goes there until you agree. You can turn it off in the settings. It is free for about 35 questions a day. After that it says when it goes on.

It is fine for finding things and for small changes. For planning a whole trip, a model with your own key does better.

## A model of your own {#own}

Ollama and programs with the same interface as OpenAI work, if the model can use tools. Only the owner of the server can enter an address. It must be on the same computer as the server, such as `http://127.0.0.1:11434`, or use HTTPS.

With a model on your own computer, nothing you ask leaves it. Small models are slower and leave out more.

## Ask {#ask}

![An answer of the assistant with two changes. Save all is marked](beside:assistant)

> What comes next on my trip?

> What did we spend so far?

> Plan a trip with me

It reads what it needs from everything you keep. When it wants to change a trip, it shows you a list. Nothing is saved until you choose **Save all**, and **Undo all** takes it back. For now it can write only into Trip.

## Who sees your questions {#private}

![A question goes through your server to the provider you chose. With your own model it stays at home](draw:question)

Your questions, and the records needed to answer them, go to the provider that you chose, or to Cloudflare if you agreed to the small model of your server. Tupa gets nothing. The key is encrypted on your server and is never shown again. Your conversations stay on your server until you delete them, and nobody else there can read them.
