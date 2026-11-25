# Data Structure Animator

## Planned and developed by Fahim Hasnat
### Extension is under development, release date at VS Code extension marketplace expected Spring 2027
The extension opens the visualizer in a separate editor tab beside the current
editor. To try it in VS Code:

---Run **Data Structure Animator: Open Visualizer** from the Command Palette,
   or select source code and choose **Data Structure Animator: Visualize
   Selection** from the editor context menu.

When a debugger is paused, the visualizer reads numeric arrays and local
variables exposed by the active debug adapter. Use the visualizer's step or
play controls to advance the debugger and record array snapshots. The Code
view shows the selected code (or the full file when there is no selection) and
highlights the current paused line when available. Without an active debug
session, the visualizer shows a sample animation.


<<<<<<< HEAD
Use the sample selector to switch between the binary-search and FIFO queue
animations. The queue sample shows enqueue at the rear, dequeue at the front,
and the changing front/rear pointers. Numeric C++ `std::queue` locals are also
visualized front-to-rear when the debug adapter exposes their underlying
indexed container.

Array items glide to their updated positions between snapshots. Motion is
limited to changed items and honors the operating system's reduced-motion
setting; there are no continuous visual effects.

The visualizer is constrained to the available VS Code editor tab size. Long
trace and inspector content scrolls inside its own panel; narrow editor groups
collapse side panels instead of causing the whole tab to overflow.

The extension does not execute selected code. Runtime visualization currently
depends on the debug adapter exposing indexed numeric array elements or the
underlying indexed container of a C++ `std::stack` or `std::queue` in the
current frame's Locals scope.
>>>>>>> dbc1fec3261fab259191399ed1bf5a82758693b6
